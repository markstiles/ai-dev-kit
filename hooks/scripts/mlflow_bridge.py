"""
MLflow Bridge for GitHub Copilot Agent Hooks.

Creates a single trace per session with nested child spans across separate
hook processes. Uses InMemoryTraceManager reconstruction to inject parent
context into each new process so that start_detached_span() can create
properly-parented child spans.

Architecture:
    sessionStart  → creates and immediately exports a visible root span
    child events  → reconstruct parent context and create nested child spans
    sessionEnd    → best-effort summary child; stale sessions are summarized later
"""
import sys
import os
import io
import json
import uuid
import argparse
import time
from datetime import datetime, timezone


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
EVALUATIONS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", "evaluations"))


def _normalize_event_name(event_name):
    aliases = {
        "SessionStart": "sessionStart",
        "sessionStart": "sessionStart",
        "UserPromptSubmit": "userPromptSubmit",
        "userPromptSubmit": "userPromptSubmit",
        "userPromptSubmitted": "userPromptSubmit",
        "PreToolUse": "preToolUse",
        "preToolUse": "preToolUse",
        "Stop": "stop",
        "stop": "stop",
        "sessionEnd": "stop",
    }
    return aliases.get(event_name, event_name)

import mlflow

# Force UTF-8 stdout/stderr on Windows to prevent UnicodeEncodeError from MLflow's emoji output
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

from mlflow.tracking import MlflowClient
from mlflow.tracing.trace_manager import InMemoryTraceManager
from mlflow.tracing.provider import start_detached_span
from mlflow.entities.span import LiveSpan
from mlflow.entities import TraceInfo, SpanType, SpanStatus, SpanStatusCode
from mlflow.entities.trace_state import TraceState
from mlflow.entities.trace_location import (
    TraceLocation,
    TraceLocationType,
    MlflowExperimentLocation,
)
from opentelemetry.sdk.trace import _Span as OTelSpan
from opentelemetry.trace import SpanContext, TraceFlags
from mlflow.tracing.constant import SpanAttributeKey
from mlflow.tracing.provider import _get_tracer

# Ensure the config utility file can be imported cleanly
sys.path.insert(0, SCRIPT_DIR)
if EVALUATIONS_DIR not in sys.path:
    sys.path.insert(0, EVALUATIONS_DIR)
import agent_config
from tracing_app.config.mlflow_config import DEFAULT_TRACKING_URI
from tracing_app.telemetry.context_manager import build_tracing_context, get_experiment_id_for_trace

SESSION_STATE_DIR = SCRIPT_DIR


# ---------------------------------------------------------------------------
# State persistence (per-session to avoid cross-conversation contamination)
# ---------------------------------------------------------------------------

def _state_path(copilot_session_id):
    """Return the state file path for a specific Copilot session."""
    safe_id = copilot_session_id.replace("/", "_").replace("\\", "_")
    return os.path.join(SESSION_STATE_DIR, f".mlflow_state_{safe_id}.json")


def load_session(copilot_session_id, require_trace=True):
    """Load session state for a specific Copilot session."""
    path = _state_path(copilot_session_id)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if not require_trace:
                    return data
                if data.get("trace_id") and data.get("span_id"):
                    return data
        except Exception:
            pass
    return None


def save_session(data):
    """Persist session state to a per-session file."""
    path = _state_path(data["copilot_session_id"])
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def update_session(copilot_session_id, updates):
    """Patch an existing session state file with new metadata."""
    current = load_session(copilot_session_id, require_trace=False)
    if not current:
        return
    current.update(updates)
    save_session(current)


def clear_session(copilot_session_id):
    """Remove a session's state file."""
    path = _state_path(copilot_session_id)
    if os.path.exists(path):
        os.remove(path)


def _emit_summary_span(client, ctx, reason, payload):
    """Attach a summary span under an existing root trace.

    Uses start_detached_span so that the span is created in the hook process's
    local OTel context and then flushed to the server via client.end_span().
    This works because the root trace is kept open (IN_PROGRESS) in the
    server's InMemoryTraceManager — _create_root_trace no longer calls
    end_trace() prematurely — so each end_span() call accumulates into the
    existing in-memory trace state rather than overwriting the artifact.
    """
    parent_otel, _ = reconstruct_parent(_normalize_session_context(ctx), for_end=False)
    event_time_ns = _timestamp_to_ns(payload.get("timestamp"))
    child_otel = start_detached_span(
        name=f"session: {reason}",
        parent=parent_otel,
        start_time_ns=event_time_ns,
    )
    if child_otel is None:
        return False

    child_otel.set_attribute(SpanAttributeKey.SPAN_TYPE, SpanType.AGENT)
    child_span_id = format(child_otel.context.span_id, "016x")
    mgr = InMemoryTraceManager.get_instance()
    child_live = mgr.get_span_from_id(ctx["trace_id"], child_span_id)

    if child_live:
        child_live.set_inputs(payload)
        child_live.set_attribute("copilot.event", reason)
        child_live.set_attribute("copilot.session_id", ctx.get("copilot_session_id", ""))
        child_live.set_attribute("copilot.agent", ctx.get("agent_name", ""))
        try:
            client.end_span(
                trace_id=ctx["trace_id"],
                span_id=child_span_id,
                outputs=payload,
                status=SpanStatus(SpanStatusCode.OK),
                end_time_ns=_end_time_ns(event_time_ns),
            )
        except Exception as e:
            print(f"[mlflow_bridge] _emit_summary_span({reason}) failed: {e}", file=sys.stderr)
            return False
        return True

    return False


def _cleanup_stale_states(client, max_age_hours=24):
    """Finalize or remove state files older than max_age_hours."""
    import glob
    cutoff = time.time() - (max_age_hours * 3600)
    for f in glob.glob(os.path.join(SESSION_STATE_DIR, ".mlflow_state_*.json")):
        try:
            if os.path.getmtime(f) < cutoff:
                try:
                    with open(f, "r", encoding="utf-8") as handle:
                        ctx = json.load(handle)
                    stale_payload = {
                        "status": "abandoned",
                        "reason": "stale_session_state",
                        "last_event": ctx.get("last_event", "sessionStart"),
                        "last_seen_ms": ctx.get("last_seen_ms", ctx.get("start_time_ms")),
                    }
                    _emit_summary_span(client, ctx, "staleCleanup", stale_payload)
                    # Close the trace so it isn't left open indefinitely.
                    try:
                        client.end_trace(
                            trace_id=ctx.get("trace_id"),
                            outputs=stale_payload,
                            status=SpanStatusCode.OK,
                        )
                    except Exception:
                        pass
                except Exception:
                    pass
                os.remove(f)
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Cross-process trace reconstruction
# ---------------------------------------------------------------------------

def reconstruct_parent(ctx, for_end=False):
    """
    Re-create the root span's in-memory context so that child spans can be
    attached to the same trace from a fresh process.

    Args:
        ctx: Session state dict from disk.
        for_end: If True (sessionEnd), the OTel span is started and populated
                 with stored session data so it can be properly ended and
                 exported. If False (child events), the span exists only as
                 an OTel context anchor — never started, never exported.

    Returns:
        (otel_span, live_span) tuple. otel_span is the OTel _Span for use as
        parent in start_detached_span. live_span is the LiveSpan wrapper
        (useful for setting inputs/attributes before ending).
    """
    trace_id = ctx["trace_id"]
    span_id = ctx["span_id"]
    experiment_id = ctx["experiment_id"]

    # Convert MLflow hex IDs -> OTel integer IDs
    otel_trace_id = int(trace_id.replace("tr-", ""), 16)
    otel_span_id = int(span_id, 16)

    # Build TraceInfo
    trace_info = TraceInfo(
        trace_id=trace_id,
        trace_location=TraceLocation(
            type=TraceLocationType.MLFLOW_EXPERIMENT,
            mlflow_experiment=MlflowExperimentLocation(experiment_id=experiment_id),
        ),
        request_time=ctx.get("start_time_ms", int(time.time() * 1000)),
        state=TraceState.IN_PROGRESS,
    )

    # Build OTel SpanContext with the original IDs
    span_ctx = SpanContext(
        trace_id=otel_trace_id,
        span_id=otel_span_id,
        is_remote=False,
        trace_flags=TraceFlags(TraceFlags.SAMPLED),
    )

    # Get the MLflow span processor so on_end fires correctly
    tracer = _get_tracer(__name__)
    span_processor = tracer.span_processor

    # Use stored session name or fallback
    span_name = ctx.get("session_name", "session-root")

    otel_span = OTelSpan(
        name=span_name,
        context=span_ctx,
        attributes={SpanAttributeKey.REQUEST_ID: json.dumps(trace_id)},
        span_processor=span_processor,
    )

    if for_end:
        # Set _start_time directly instead of calling otel_span.start().
        # otel_span.start() triggers span_processor.on_start() which calls
        # _start_trace() → generate_trace_id_v3() → register_trace(), creating
        # a NEW trace with a different ID and REPLACING the one we just
        # registered above. This breaks end_trace() because the original trace
        # ID is gone from InMemoryTraceManager. Setting _start_time directly
        # gives _update_trace_info a valid nanosecond value without triggering
        # the on_start() side effects.
        start_time_ns = ctx.get("start_time_ms", int(time.time() * 1000)) * 1_000_000
        otel_span._start_time = start_time_ns

    # Wrap in LiveSpan with correct span type
    live_span = LiveSpan(otel_span, trace_id, SpanType.AGENT)

    # Apply stored session inputs so request_preview is populated
    stored_inputs = ctx.get("inputs")
    if stored_inputs:
        live_span.set_inputs(stored_inputs)

    # Apply stored attributes
    live_span.set_attribute("copilot.event", "sessionStart")
    live_span.set_attribute("copilot.session_id", ctx.get("copilot_session_id", ""))
    live_span.set_attribute("copilot.agent", ctx.get("agent_name", ""))

    # Register in the singleton manager
    mgr = InMemoryTraceManager.get_instance()
    mgr.register_trace(otel_trace_id, trace_info)
    mgr.register_span(live_span)

    return otel_span, live_span


def _normalize_session_context(ctx):
    """Backfill tracing_context for older state files and keep one payload shape."""
    normalized = dict(ctx)
    tracing_context = normalized.get("tracing_context")
    if isinstance(tracing_context, dict):
        normalized.update({
            "trace_id": tracing_context.get("trace_id", normalized.get("trace_id")),
            "span_id": tracing_context.get("parent_span_id", normalized.get("span_id")),
            "experiment_id": tracing_context.get("experiment_id", normalized.get("experiment_id")),
        })
        return normalized

    normalized["tracing_context"] = build_tracing_context(
        trace_id=normalized["trace_id"],
        parent_span_id=normalized["span_id"],
        experiment_id=normalized.get("experiment_id"),
        session_id=normalized.get("copilot_session_id"),
        agent_name=normalized.get("agent_name"),
        definition_source="hook_bridge",
    )
    return normalized


def _session_state_payload(copilot_session_id, agent_name, base_inputs, start_time_ms):
    return {
        "copilot_session_id": copilot_session_id,
        "session_name": f"Session: {copilot_session_id}",
        "agent_name": agent_name,
        "inputs": base_inputs,
        "start_time_ms": start_time_ms,
        "assistant_message_ids": [],
        "assistant_message_pending_ids": [],
        "last_event": "sessionStart",
        "last_seen_ms": int(time.time() * 1000),
    }


def _set_trace_session_tags(client, trace_id, copilot_session_id, agent_name):
    if not trace_id:
        return

    tag_pairs = {
        "mlflow.trace.session": copilot_session_id,
        "mlflow.trace.user": agent_name,
        "copilot.session_id": copilot_session_id,
        "copilot.agent": agent_name,
    }

    for key, value in tag_pairs.items():
        try:
            client.set_trace_tag(trace_id, key, value)
        except Exception as e:
            print(f"[mlflow_bridge] set_trace_tag {key} failed: {e}", file=sys.stderr)


def _create_root_trace(client, copilot_session_id, agent_name, base_inputs, start_time_ms):
    session_name = f"Session: {copilot_session_id}"

    root = client.start_trace(
        name=session_name,
        span_type=SpanType.AGENT,
        inputs=base_inputs,
        attributes={
            "copilot.event": "sessionStart",
            "copilot.session_id": copilot_session_id,
            "copilot.agent": agent_name,
            "copilot.model": base_inputs.get("model", ""),
            "copilot.source": base_inputs.get("source", ""),
        },
        tags={
            "mlflow.trace.session": copilot_session_id,
            "mlflow.trace.user": agent_name,
            "copilot.session_id": copilot_session_id,
            "copilot.agent": agent_name,
        },
    )

    experiment_id = get_experiment_id_for_trace(root.trace_id)

    # Optimistically set session metadata in InMemoryTraceManager.
    # This works for same-process trace endings. For cross-process hook
    # endings (stop event), the stop handler re-sets this after on_start
    # refreshes the TraceInfo.
    try:
        mgr = InMemoryTraceManager.get_instance()
        with mgr.get_trace(root.trace_id) as trace:
            if trace:
                trace.info.trace_metadata["mlflow.trace.session"] = copilot_session_id
                trace.info.trace_metadata["mlflow.trace.user"] = agent_name
    except Exception as e:
        print(f"[mlflow_bridge] set trace session metadata failed: {e}", file=sys.stderr)

    _set_trace_session_tags(client, root.trace_id, copilot_session_id, agent_name)

    # Do NOT call end_trace() here. Keeping the trace open (IN_PROGRESS) in the
    # server's InMemoryTraceManager is essential so that child spans added by
    # subsequent hook processes (userPromptSubmit, preToolUse, stop) are appended
    # to the same trace instead of overwriting it. end_trace() is called by the
    # stop-event handler once the session is fully complete.

    state = _session_state_payload(copilot_session_id, agent_name, base_inputs, start_time_ms)
    state.update(
        {
            "trace_id": root.trace_id,
            "span_id": root.span_id,
            "experiment_id": experiment_id,
            "pending_root": False,
            "tracing_context": build_tracing_context(
                trace_id=root.trace_id,
                parent_span_id=root.span_id,
                experiment_id=experiment_id,
                session_id=copilot_session_id,
                agent_name=agent_name,
                definition_source="hook_bridge",
            ),
        }
    )
    save_session(state)
    return state


def _save_pending_session(copilot_session_id, agent_name, base_inputs, start_time_ms):
    state = _session_state_payload(copilot_session_id, agent_name, base_inputs, start_time_ms)
    state.update(
        {
            "trace_id": None,
            "span_id": None,
            "experiment_id": None,
            "pending_root": True,
            "tracing_context": {},
        }
    )
    save_session(state)
    return state


def _ensure_session_root(client, copilot_session_id, agent_name, hook_payload):
    existing_ctx = load_session(copilot_session_id, require_trace=False)
    if existing_ctx and existing_ctx.get("trace_id") and existing_ctx.get("span_id"):
        return _normalize_session_context(existing_ctx)

    base_inputs = dict(hook_payload)
    start_time_ms = int(time.time() * 1000)
    if existing_ctx:
        base_inputs = dict(existing_ctx.get("inputs") or base_inputs)
        start_time_ms = existing_ctx.get("start_time_ms", start_time_ms)

    return _create_root_trace(client, copilot_session_id, agent_name, base_inputs, start_time_ms)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def get_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--event", required=True, help="Copilot hook event name")
    return parser.parse_args()


def _first_non_empty(*values):
    for value in values:
        if isinstance(value, str):
            candidate = value.strip()
            if candidate:
                return candidate
        elif value:
            return value
    return None


def _timestamp_to_ns(timestamp_value):
    if not timestamp_value or not isinstance(timestamp_value, str):
        return None

    normalized = timestamp_value.strip()
    if not normalized:
        return None

    try:
        if normalized.endswith("Z"):
            normalized = normalized[:-1] + "+00:00"
        parsed = datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return int(parsed.timestamp() * 1_000_000_000)
    except ValueError:
        return None


def _end_time_ns(start_time_ns, min_duration_ns=1_000_000):
    if start_time_ns is None:
        return None
    return start_time_ns + min_duration_ns


def _get_nested(mapping, *path):
    current = mapping
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current


def _iter_transcript_events(transcript_path):
    if not transcript_path or not os.path.exists(transcript_path):
        return

    try:
        with open(transcript_path, "r", encoding="utf-8") as handle:
            for line in handle:
                record = line.strip()
                if not record:
                    continue
                try:
                    parsed = json.loads(record)
                except json.JSONDecodeError:
                    continue
                if isinstance(parsed, dict):
                    yield parsed
    except OSError:
        return


def _extract_assistant_messages(transcript_path):
    messages = []
    for event in _iter_transcript_events(transcript_path):
        if event.get("type") != "assistant.message":
            continue

        data = event.get("data") or {}
        content = data.get("content") or ""
        reasoning_text = data.get("reasoningText") or ""

        normalized_content = content.strip()
        normalized_reasoning = reasoning_text.strip()

        # Skip events with neither content nor reasoning
        if not normalized_content and not normalized_reasoning:
            continue

        message_id = data.get("messageId") or event.get("id") or ""
        messages.append(
            {
                "message_id": message_id,
                "content": normalized_content,
                "reasoning_text": normalized_reasoning,
                "timestamp": event.get("timestamp", ""),
            }
        )

    return messages


def _normalize_message_id(value):
    if not isinstance(value, str):
        return None

    normalized = value.strip()
    if not normalized:
        return None

    if normalized.startswith('"') and normalized.endswith('"') and len(normalized) >= 2:
        normalized = normalized[1:-1]

    return normalized or None


def _get_persisted_assistant_message_ids(client, trace_id):
    if not trace_id:
        return set()

    try:
        trace = client.get_trace(trace_id)
    except Exception:
        return set()

    trace_data = getattr(trace, "data", None)
    spans = getattr(trace_data, "spans", None) or []
    persisted_ids = set()

    for span in spans:
        attributes = getattr(span, "attributes", None) or {}
        message_id = _normalize_message_id(attributes.get("copilot.message_id"))
        if message_id:
            persisted_ids.add(message_id)

    return persisted_ids


def _reconcile_assistant_message_state(client, ctx, timeout_seconds=0.75):
    pending_ids = list(ctx.get("assistant_message_pending_ids") or [])
    if not pending_ids:
        return []

    verified_ids = list(ctx.get("assistant_message_ids") or [])
    verified_set = set(verified_ids)
    pending_set = set(pending_ids)
    newly_verified = []

    deadline = time.monotonic() + timeout_seconds
    while True:
        persisted_ids = _get_persisted_assistant_message_ids(client, ctx.get("trace_id"))
        matched_ids = [message_id for message_id in pending_ids if message_id in persisted_ids]

        for message_id in matched_ids:
            if message_id not in verified_set:
                verified_ids.append(message_id)
                verified_set.add(message_id)
                newly_verified.append(message_id)
            pending_set.discard(message_id)

        if not pending_set or time.monotonic() >= deadline:
            break

        time.sleep(0.1)

    ctx["assistant_message_ids"] = verified_ids
    ctx["assistant_message_pending_ids"] = [message_id for message_id in pending_ids if message_id in pending_set]
    return newly_verified


def _get_unseen_assistant_messages(ctx, transcript_path, wait_for_new=False, timeout_seconds=0.75):
    assistant_messages = _extract_assistant_messages(transcript_path)
    seen_message_ids = set(ctx.get("assistant_message_ids") or [])
    seen_message_ids.update(ctx.get("assistant_message_pending_ids") or [])

    def select_unseen(messages):
        unseen = []
        for assistant_message in messages:
            message_id = assistant_message.get("message_id")
            if message_id and message_id in seen_message_ids:
                continue
            unseen.append(assistant_message)
        return unseen

    unseen_messages = select_unseen(assistant_messages)

    if wait_for_new and not unseen_messages and transcript_path:
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            time.sleep(0.1)
            assistant_messages = _extract_assistant_messages(transcript_path)
            unseen_messages = select_unseen(assistant_messages)
            if unseen_messages:
                break

    return assistant_messages, unseen_messages


def _emit_assistant_message_spans(client, ctx, assistant_messages, start_index=1, total_messages=None, parent_otel=None):
    if not assistant_messages:
        return []

    if parent_otel is None:
        parent_otel, _ = reconstruct_parent(_normalize_session_context(ctx), for_end=False)
    emitted_message_ids = []
    if total_messages is None:
        total_messages = start_index + len(assistant_messages) - 1

    for index, assistant_message in enumerate(assistant_messages, start=start_index):
        content = assistant_message.get("content", "")
        reasoning_text = assistant_message.get("reasoning_text", "")

        # Build a meaningful preview: prefer content, fall back to reasoning
        preview_source = content or reasoning_text
        prefix = "assistantResponse" if content else "thinking"
        preview = preview_source[:80]
        if len(preview_source) > 80:
            preview += "..."

        message_time_ns = _timestamp_to_ns(assistant_message.get("timestamp"))

        child_otel = start_detached_span(
            name=f"{prefix}: {preview}",
            parent=parent_otel,
            start_time_ns=message_time_ns,
        )
        if child_otel is None:
            continue

        child_otel.set_attribute(SpanAttributeKey.SPAN_TYPE, SpanType.CHAT_MODEL)
        child_span_id = format(child_otel.context.span_id, "016x")

        mgr = InMemoryTraceManager.get_instance()
        child_live = mgr.get_span_from_id(ctx["trace_id"], child_span_id)
        if not child_live:
            continue

        outputs = {
            "message_id": assistant_message["message_id"],
            "content": content,
            "reasoning_text": reasoning_text,
            "timestamp": assistant_message["timestamp"],
            "message_index": index,
            "message_count": total_messages,
        }

        child_live.set_inputs(outputs)
        child_live.set_attribute("copilot.event", "assistantMessage")
        child_live.set_attribute("copilot.session_id", ctx.get("copilot_session_id", ""))
        child_live.set_attribute("copilot.agent", ctx.get("agent_name", ""))
        child_live.set_attribute("copilot.message_id", assistant_message["message_id"])
        child_live.set_attribute("copilot.message_index", str(index))
        child_live.set_attribute("copilot.message_count", str(total_messages))
        child_live.set_attribute("copilot.response_length", str(len(content)))
        if reasoning_text:
            child_live.set_attribute("copilot.has_reasoning", "true")
            child_live.set_attribute("copilot.reasoning_length", str(len(reasoning_text)))

        try:
            client.end_span(
                trace_id=ctx["trace_id"],
                span_id=child_span_id,
                outputs=outputs,
                status=SpanStatus(SpanStatusCode.OK),
                end_time_ns=_end_time_ns(message_time_ns),
            )
            message_id = assistant_message.get("message_id")
            if message_id:
                emitted_message_ids.append(message_id)
        except Exception as e:
            print(f"[mlflow_bridge] end_span assistantMessage failed: {e}", file=sys.stderr)

    return emitted_message_ids


def _is_placeholder_agent_name(agent_name):
    if not isinstance(agent_name, str):
        return False
    return agent_name.strip().lower() in {"genericagent", "generic_agent", "unknownagent", "unknown_agent"}


def resolve_agent_name(hook_payload, copilot_session_id):
    """Resolve the originating agent from the most reliable available source."""
    payload_candidates = [
        hook_payload.get("agent_name"),
        hook_payload.get("agentName"),
        hook_payload.get("agent"),
        _get_nested(hook_payload, "agent", "name"),
        _get_nested(hook_payload, "metadata", "agent_name"),
        _get_nested(hook_payload, "metadata", "agentName"),
        _get_nested(hook_payload, "session", "agent_name"),
        _get_nested(hook_payload, "session", "agentName"),
    ]
    for candidate in payload_candidates:
        if isinstance(candidate, dict):
            nested_name = candidate.get("name")
            if nested_name and not _is_placeholder_agent_name(nested_name):
                return nested_name
        elif candidate and not _is_placeholder_agent_name(candidate):
            return candidate

    env_candidates = [
        os.environ.get("COPILOT_AGENT_NAME"),
        os.environ.get("GITHUB_COPILOT_AGENT_NAME"),
        os.environ.get("VSCODE_COPILOT_AGENT_NAME"),
    ]
    env_agent_name = _first_non_empty(*env_candidates)
    if env_agent_name and not _is_placeholder_agent_name(env_agent_name):
        return env_agent_name

    ctx = load_session(copilot_session_id, require_trace=False)
    if ctx:
        state_agent_name = ctx.get("agent_name")
        if state_agent_name and not _is_placeholder_agent_name(state_agent_name):
            return state_agent_name

    return env_agent_name or "GenericAgent"


def main():
    args = get_arguments()
    normalized_event = _normalize_event_name(args.event)

    try:
        hook_payload = json.loads(sys.stdin.read())
    except Exception:
        hook_payload = {"error": "Failed to parse stdin json data"}

    # Copilot sends session_id (snake_case) in every hook payload
    copilot_session_id = hook_payload.get("session_id") or str(uuid.uuid4())
    agent_name = resolve_agent_name(hook_payload, copilot_session_id)
    explicit_agent_name = not _is_placeholder_agent_name(agent_name)

    if args.event == "sessionStart" and not explicit_agent_name:
        mlflow.set_tracking_uri(DEFAULT_TRACKING_URI)
    else:
        agent_config.initialize_agent_tracking(agent_name)
    client = MlflowClient()

    # ------------------------------------------------------------------
    # sessionStart - create and export the root trace immediately
    # ------------------------------------------------------------------
    if normalized_event == "sessionStart":
        # Clean up stale state files from previous sessions.
        # This adds a best-effort summary span for sessions that never emitted
        # sessionEnd, then removes their local state file.
        _cleanup_stale_states(client)

        existing_ctx = load_session(copilot_session_id, require_trace=False)
        if existing_ctx and existing_ctx.get("trace_id") and existing_ctx.get("span_id"):
            update_session(
                copilot_session_id,
                {
                    "agent_name": agent_name,
                    "last_event": "sessionStart",
                    "last_seen_ms": int(time.time() * 1000),
                },
            )
            return

        if explicit_agent_name:
            _ensure_session_root(client, copilot_session_id, agent_name, hook_payload)
        else:
            _save_pending_session(
                copilot_session_id,
                agent_name,
                hook_payload,
                int(time.time() * 1000),
            )

    # ------------------------------------------------------------------
    # Child events - create nested spans under the root trace
    # ------------------------------------------------------------------
    elif normalized_event in ("userPromptSubmit", "preToolUse"):
        ctx = load_session(copilot_session_id, require_trace=False)
        if not ctx:
            ctx = _ensure_session_root(client, copilot_session_id, agent_name, hook_payload)
        elif not ctx.get("trace_id") or not ctx.get("span_id"):
            ctx = _ensure_session_root(client, copilot_session_id, agent_name, hook_payload)
        else:
            ctx = _normalize_session_context(ctx)

        _reconcile_assistant_message_state(client, ctx)

        # Reconstruct parent OTel context ONCE for this process. Calling
        # reconstruct_parent() multiple times replaces the trace entry in
        # InMemoryTraceManager (via register_trace), wiping any spans
        # registered by earlier calls in this process.
        parent_otel, _ = reconstruct_parent(ctx, for_end=False)

        transcript_path = (
            hook_payload.get("transcript_path")
            or _get_nested(ctx, "inputs", "transcript_path")
        )
        all_assistant_messages, unseen_assistant_messages = _get_unseen_assistant_messages(
            ctx,
            transcript_path,
            wait_for_new=(normalized_event == "preToolUse"),
        )
        emitted_assistant_message_ids = _emit_assistant_message_spans(
            client,
            ctx,
            unseen_assistant_messages,
            start_index=(len(all_assistant_messages) - len(unseen_assistant_messages)) + 1,
            total_messages=len(all_assistant_messages),
            parent_otel=parent_otel,
        )
        if emitted_assistant_message_ids:
            ctx["assistant_message_pending_ids"] = (ctx.get("assistant_message_pending_ids") or []) + emitted_assistant_message_ids
            _reconcile_assistant_message_state(client, ctx)

        # Determine span type and build outputs
        hook_event_time_ns = _timestamp_to_ns(hook_payload.get("timestamp"))
        if normalized_event == "preToolUse":
            tool_name = hook_payload.get("tool_name", "unknown")
            span_type = SpanType.TOOL
            span_name = f"tool: {tool_name}"
            outputs = {"tool_name": tool_name}
            extra_attrs = {"copilot.tool_name": tool_name}
        else:
            span_type = SpanType.CHAT_MODEL
            prompt_text = hook_payload.get("prompt", "")
            span_name = "userPromptSubmit"
            outputs = {"prompt_length": len(prompt_text)}
            extra_attrs = {"copilot.prompt_length": str(len(prompt_text))}

        child_otel = start_detached_span(
            name=span_name,
            parent=parent_otel,
            start_time_ns=hook_event_time_ns,
        )

        if child_otel is None:
            print(f"[mlflow_bridge] Failed to create span for {normalized_event}.", file=sys.stderr)
            return

        child_otel.set_attribute(SpanAttributeKey.SPAN_TYPE, span_type)
        child_span_id = format(child_otel.context.span_id, "016x")

        mgr = InMemoryTraceManager.get_instance()
        child_live = mgr.get_span_from_id(ctx["trace_id"], child_span_id)

        if child_live:
            child_live.set_inputs(hook_payload)
            child_live.set_attribute("copilot.event", normalized_event)
            child_live.set_attribute("copilot.session_id", copilot_session_id)
            child_live.set_attribute("copilot.agent", agent_name)

            for k, v in extra_attrs.items():
                child_live.set_attribute(k, v)

            client.end_span(
                trace_id=ctx["trace_id"],
                span_id=child_span_id,
                outputs=outputs,
                status=SpanStatus(SpanStatusCode.OK),
                end_time_ns=_end_time_ns(hook_event_time_ns),
            )

        update_session(
            copilot_session_id,
            {
                "assistant_message_ids": ctx.get("assistant_message_ids", []),
                "assistant_message_pending_ids": ctx.get("assistant_message_pending_ids", []),
                "last_event": normalized_event,
                "last_seen_ms": int(time.time() * 1000),
            },
        )

    # ------------------------------------------------------------------
    # sessionEnd - add a final summary span and close the trace
    # ------------------------------------------------------------------
    elif normalized_event == "stop":
        ctx = load_session(copilot_session_id, require_trace=False)
        if not ctx:
            print("[mlflow_bridge] Skipping stop: no session state.", file=sys.stderr)
            return
        if not ctx.get("trace_id") or not ctx.get("span_id"):
            clear_session(copilot_session_id)
            return
        ctx = _normalize_session_context(ctx)

        _reconcile_assistant_message_state(client, ctx, timeout_seconds=1.5)

        # Reconstruct root span with for_end=True so otel_span.start() is called.
        # This gives the span a valid start_time, which is required by
        # _update_trace_info (start_time // 1_000_000). Without it, on_end raises
        # a TypeError and the trace silently stays IN_PROGRESS forever.
        # on_start also fires here and refreshes the TraceInfo in InMemoryTraceManager.
        #
        # IMPORTANT: Call reconstruct_parent() exactly ONCE for the entire stop
        # handler. register_trace() replaces the trace in InMemoryTraceManager,
        # wiping any spans registered by prior calls in this process.
        parent_otel, _ = reconstruct_parent(ctx, for_end=True)

        # Set session metadata NOW, after on_start has overwritten the TraceInfo.
        # This is what makes the trace appear in MLflow's Sessions tab.
        mgr = InMemoryTraceManager.get_instance()
        with mgr.get_trace(ctx["trace_id"]) as trace:
            if trace:
                trace.info.trace_metadata["mlflow.trace.session"] = copilot_session_id
                trace.info.trace_metadata["mlflow.trace.user"] = ctx.get("agent_name", "")

        _set_trace_session_tags(client, ctx["trace_id"], copilot_session_id, ctx.get("agent_name", ""))

        transcript_path = (
            hook_payload.get("transcript_path")
            or _get_nested(ctx, "inputs", "transcript_path")
        )
        assistant_messages, unseen_assistant_messages = _get_unseen_assistant_messages(ctx, transcript_path)
        emitted_assistant_message_ids = _emit_assistant_message_spans(
            client,
            ctx,
            unseen_assistant_messages,
            start_index=(len(assistant_messages) - len(unseen_assistant_messages)) + 1,
            total_messages=len(assistant_messages),
            parent_otel=parent_otel,
        )
        if emitted_assistant_message_ids:
            ctx["assistant_message_pending_ids"] = (ctx.get("assistant_message_pending_ids") or []) + emitted_assistant_message_ids
            _reconcile_assistant_message_state(client, ctx, timeout_seconds=1.5)
        emitted_assistant_messages = len(emitted_assistant_message_ids)

        # Create and end the sessionEnd child span.
        stop_event_time_ns = _timestamp_to_ns(hook_payload.get("timestamp"))
        child_otel = start_detached_span(
            name="session: sessionEnd",
            parent=parent_otel,
            start_time_ns=stop_event_time_ns,
        )
        if child_otel is not None:
            child_span_id = format(child_otel.context.span_id, "016x")
            child_live = mgr.get_span_from_id(ctx["trace_id"], child_span_id)
            if child_live:
                child_live.set_inputs(
                    {
                        "status": "session_ended",
                        "assistant_message_count": len(assistant_messages),
                        "assistant_message_spans_emitted": emitted_assistant_messages,
                        **hook_payload,
                    }
                )
                child_live.set_attribute("copilot.event", "sessionEnd")
                child_live.set_attribute("copilot.session_id", copilot_session_id)
                child_live.set_attribute("copilot.agent", agent_name)
                try:
                    client.end_span(
                        trace_id=ctx["trace_id"],
                        span_id=child_span_id,
                        outputs={
                            "status": "session_ended",
                            "assistant_message_count": len(assistant_messages),
                            "assistant_message_spans_emitted": emitted_assistant_messages,
                        },
                        status=SpanStatus(SpanStatusCode.OK),
                        end_time_ns=_end_time_ns(stop_event_time_ns),
                    )
                except Exception as e:
                    print(f"[mlflow_bridge] end_span sessionEnd failed: {e}", file=sys.stderr)

        # End the root trace. The root span is now started (for_end=True above),
        # so on_end fires correctly, _update_trace_info succeeds, and the full
        # trace (including mlflow.trace.session metadata) is exported to the backend.
        try:
            client.end_trace(
                trace_id=ctx["trace_id"],
                outputs={
                    "status": "session_ended",
                    "assistant_message_count": len(assistant_messages),
                    "assistant_message_spans_emitted": emitted_assistant_messages,
                },
                status=SpanStatusCode.OK,
                end_time_ns=_end_time_ns(stop_event_time_ns),
            )
        except Exception as e:
            print(f"[mlflow_bridge] end_trace on stop failed: {e}", file=sys.stderr)

        clear_session(copilot_session_id)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Never let tracing failures block Copilot hook processing.
        # Common cause: MLflow server not running at localhost:5000.
        print(f"[mlflow_bridge] Unhandled error (is the MLflow server running?): {exc}", file=sys.stderr)
    finally:
        try:
            mlflow.flush_trace_async_logging(terminate=True)
        except Exception:
            pass
