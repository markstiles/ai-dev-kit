"""
MLflow Bridge for GitHub Copilot Agent Hooks.

Creates a separate trace per conversational turn, grouped into a single
session via MLflow's ``mlflow.trace.session`` metadata.  Each
``userPromptSubmit`` starts a new trace; tool calls and assistant responses
are child spans within that trace.

Architecture:
    sessionStart     → initialises session-level state (no trace created)
    userPromptSubmit → finalises previous turn trace (if any), starts new trace
    preToolUse       → adds a tool child span under the current turn trace
    stop             → finalises current turn trace, cleans up session state

Trace shape (per turn):
    Trace  (unique trace_id, tagged  mlflow.trace.session = <session_id>)
    └── Turn N: <prompt preview>          SpanType.AGENT
        ├── tool: file_search             SpanType.TOOL
        ├── tool: list_dir                SpanType.TOOL
        └── assistantResponse: …          SpanType.CHAT_MODEL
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
from tracing_app.telemetry.context_manager import get_experiment_id_for_trace

SESSION_STATE_DIR = SCRIPT_DIR


# ---------------------------------------------------------------------------
# State persistence (per-session to avoid cross-conversation contamination)
# ---------------------------------------------------------------------------

def _state_path(copilot_session_id):
    """Return the state file path for a specific Copilot session."""
    safe_id = copilot_session_id.replace("/", "_").replace("\\", "_")
    return os.path.join(SESSION_STATE_DIR, f".mlflow_state_{safe_id}.json")


def load_session(copilot_session_id, require_turn=False):
    """Load session state for a specific Copilot session.

    Args:
        copilot_session_id: The Copilot session identifier.
        require_turn: If True, only return state when an active turn trace
                      exists (has trace_id and span_id in current_turn).
    """
    path = _state_path(copilot_session_id)
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if not require_turn:
                    return data
                turn = data.get("current_turn")
                if turn and turn.get("trace_id") and turn.get("span_id"):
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
    current = load_session(copilot_session_id, require_turn=False)
    if not current:
        return
    current.update(updates)
    save_session(current)


def clear_session(copilot_session_id):
    """Remove a session's state file."""
    path = _state_path(copilot_session_id)
    if os.path.exists(path):
        os.remove(path)


# ---------------------------------------------------------------------------
# Turn context helpers
# ---------------------------------------------------------------------------

def _get_turn_context(session_state):
    """Build the context dict needed by reconstruct_parent from turn state."""
    turn = session_state.get("current_turn")
    if not turn or not turn.get("trace_id") or not turn.get("span_id"):
        return None

    turn_number = turn.get("turn_number", "?")
    prompt_text = turn.get("prompt_text", "")
    prompt_preview = (prompt_text or "")[:80]
    if len(prompt_text or "") > 80:
        prompt_preview += "..."
    turn_name = f"Turn {turn_number}: {prompt_preview}" if prompt_preview else f"Turn {turn_number}"

    return {
        "trace_id": turn["trace_id"],
        "span_id": turn["span_id"],
        "experiment_id": session_state.get("experiment_id"),
        "copilot_session_id": session_state.get("copilot_session_id"),
        "agent_name": session_state.get("agent_name"),
        "session_name": turn_name,
        "start_time_ms": turn.get("start_time_ms"),
        "inputs": {
            "prompt": prompt_text,
            "turn_number": turn_number,
        },
        "attributes": {
            "copilot.turn_number": str(turn_number),
            "copilot.prompt_length": str(len(prompt_text or "")),
        },
    }


def _build_message_ctx(session_state):
    """Build a mutable context dict for assistant message reconciliation.

    Combines turn-level message tracking with session-level seen IDs.
    After calling reconciliation helpers, copy the results back into the
    session state via ``_apply_message_ctx``.
    """
    turn = session_state.get("current_turn") or {}
    return {
        "trace_id": turn.get("trace_id"),
        "assistant_message_ids": list(turn.get("assistant_message_ids") or []),
        "assistant_message_pending_ids": list(turn.get("assistant_message_pending_ids") or []),
        # Session-level set of all previously-seen messages (prevents re-emit)
        "_session_seen_ids": set(session_state.get("all_assistant_message_ids") or []),
    }


def _apply_message_ctx(session_state, msg_ctx):
    """Write reconciled message tracking back into session state."""
    turn = session_state.get("current_turn")
    if turn:
        turn["assistant_message_ids"] = msg_ctx.get("assistant_message_ids", [])
        turn["assistant_message_pending_ids"] = msg_ctx.get("assistant_message_pending_ids", [])


def _cleanup_stale_states(client, max_age_hours=24):
    """Finalize or remove state files older than max_age_hours."""
    import glob
    cutoff = time.time() - (max_age_hours * 3600)
    for f in glob.glob(os.path.join(SESSION_STATE_DIR, ".mlflow_state_*.json")):
        try:
            if os.path.getmtime(f) < cutoff:
                try:
                    with open(f, "r", encoding="utf-8") as handle:
                        state = json.load(handle)
                    # If there's an active turn, try to close its trace
                    turn = state.get("current_turn")
                    if turn and turn.get("trace_id"):
                        turn_ctx = _get_turn_context(state)
                        if turn_ctx:
                            try:
                                reconstruct_parent(turn_ctx, for_end=True)
                                client.end_trace(
                                    trace_id=turn["trace_id"],
                                    outputs={"status": "abandoned", "reason": "stale_session_state"},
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
        ctx: Context dict with trace_id, span_id, experiment_id keys.
        for_end: If True, the OTel span is populated with start_time so it
                 can be properly ended and exported. If False, the span
                 exists only as an OTel context anchor.

    Returns:
        (otel_span, live_span) tuple.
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

    span_name = ctx.get("session_name", "turn-root")

    otel_span = OTelSpan(
        name=span_name,
        context=span_ctx,
        attributes={SpanAttributeKey.REQUEST_ID: json.dumps(trace_id)},
        span_processor=span_processor,
    )

    if for_end:
        start_time_ns = ctx.get("start_time_ms", int(time.time() * 1000)) * 1_000_000
        otel_span._start_time = start_time_ns

    # Wrap in LiveSpan with correct span type
    live_span = LiveSpan(otel_span, trace_id, SpanType.AGENT)

    # Apply stored inputs
    stored_inputs = ctx.get("inputs")
    if stored_inputs:
        live_span.set_inputs(stored_inputs)

    # Apply attributes
    live_span.set_attribute("copilot.event", "turn")
    live_span.set_attribute("copilot.session_id", ctx.get("copilot_session_id", ""))
    live_span.set_attribute("copilot.agent", ctx.get("agent_name", ""))

    # Apply turn-specific attributes (turn_number, prompt_length, etc.)
    extra_attrs = ctx.get("attributes")
    if extra_attrs:
        for k, v in extra_attrs.items():
            live_span.set_attribute(k, v)

    # Register in the singleton manager
    mgr = InMemoryTraceManager.get_instance()
    mgr.register_trace(otel_trace_id, trace_info)
    mgr.register_span(live_span)

    return otel_span, live_span


# ---------------------------------------------------------------------------
# Session and turn lifecycle
# ---------------------------------------------------------------------------

def _init_session_state(copilot_session_id, agent_name, base_inputs, start_time_ms):
    """Create session-level state without starting any trace."""
    state = {
        "copilot_session_id": copilot_session_id,
        "agent_name": agent_name,
        "inputs": base_inputs,
        "session_start_time_ms": start_time_ms,
        "experiment_id": None,
        "turn_count": 0,
        "all_assistant_message_ids": [],
        "current_turn": None,
        "last_event": "sessionStart",
        "last_seen_ms": int(time.time() * 1000),
    }
    save_session(state)
    return state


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


def _create_turn_trace(client, session_state, turn_number, prompt_text, hook_payload):
    """Create a new trace representing a single conversational turn."""
    copilot_session_id = session_state["copilot_session_id"]
    agent_name = session_state["agent_name"]
    start_time_ms = int(time.time() * 1000)

    prompt_preview = (prompt_text or "")[:80]
    if len(prompt_text or "") > 80:
        prompt_preview += "..."
    turn_name = f"Turn {turn_number}: {prompt_preview}" if prompt_preview else f"Turn {turn_number}"

    root = client.start_trace(
        name=turn_name,
        span_type=SpanType.AGENT,
        inputs={
            "prompt": prompt_text or "",
            "turn_number": turn_number,
            **{k: v for k, v in hook_payload.items() if k != "prompt"},
        },
        attributes={
            "copilot.event": "userPromptSubmit",
            "copilot.session_id": copilot_session_id,
            "copilot.agent": agent_name,
            "copilot.turn_number": str(turn_number),
            "copilot.model": hook_payload.get("model", session_state.get("inputs", {}).get("model", "")),
            "copilot.prompt_length": str(len(prompt_text or "")),
        },
        tags={
            "mlflow.trace.session": copilot_session_id,
            "mlflow.trace.user": agent_name,
            "copilot.session_id": copilot_session_id,
            "copilot.agent": agent_name,
            "copilot.turn_number": str(turn_number),
        },
    )

    experiment_id = get_experiment_id_for_trace(root.trace_id)

    # Set session metadata for MLflow Sessions UI
    try:
        mgr = InMemoryTraceManager.get_instance()
        with mgr.get_trace(root.trace_id) as trace:
            if trace:
                trace.info.trace_metadata["mlflow.trace.session"] = copilot_session_id
                trace.info.trace_metadata["mlflow.trace.user"] = agent_name
    except Exception as e:
        print(f"[mlflow_bridge] set trace session metadata failed: {e}", file=sys.stderr)

    _set_trace_session_tags(client, root.trace_id, copilot_session_id, agent_name)

    # Update session state with new turn
    if not session_state.get("experiment_id"):
        session_state["experiment_id"] = experiment_id

    turn = {
        "trace_id": root.trace_id,
        "span_id": root.span_id,
        "turn_number": turn_number,
        "start_time_ms": start_time_ms,
        "prompt_text": prompt_text or "",
        "assistant_message_ids": [],
        "assistant_message_pending_ids": [],
    }
    session_state["current_turn"] = turn
    session_state["turn_count"] = turn_number
    session_state["last_event"] = "userPromptSubmit"
    session_state["last_seen_ms"] = int(time.time() * 1000)
    save_session(session_state)

    return session_state


def _finalize_current_turn(client, session_state, hook_payload=None, is_session_end=False):
    """End the current turn's trace and clear turn-level state."""
    turn = session_state.get("current_turn")
    if not turn or not turn.get("trace_id") or not turn.get("span_id"):
        return

    turn_ctx = _get_turn_context(session_state)
    if not turn_ctx:
        return

    # Reconcile assistant messages
    msg_ctx = _build_message_ctx(session_state)
    _reconcile_assistant_message_state(client, msg_ctx, timeout_seconds=1.0)
    _apply_message_ctx(session_state, msg_ctx)

    # Reconstruct parent for ending + emitting assistant messages
    parent_otel, _ = reconstruct_parent(turn_ctx, for_end=True)

    # Set session metadata after reconstruction (on_start refreshes TraceInfo)
    mgr = InMemoryTraceManager.get_instance()
    copilot_session_id = session_state.get("copilot_session_id", "")
    agent_name = session_state.get("agent_name", "")
    with mgr.get_trace(turn["trace_id"]) as trace:
        if trace:
            trace.info.trace_metadata["mlflow.trace.session"] = copilot_session_id
            trace.info.trace_metadata["mlflow.trace.user"] = agent_name

    _set_trace_session_tags(client, turn["trace_id"], copilot_session_id, agent_name)

    # Emit any remaining assistant messages
    transcript_path = (
        (hook_payload or {}).get("transcript_path")
        or _get_nested(session_state, "inputs", "transcript_path")
    )
    # Rebuild msg_ctx for unseen check (freshest data)
    msg_ctx = _build_message_ctx(session_state)
    all_msgs, unseen_msgs = _get_unseen_assistant_messages(
        msg_ctx, transcript_path,
    )
    emitted_ids = _emit_assistant_message_spans(
        client,
        msg_ctx,
        unseen_msgs,
        start_index=(len(all_msgs) - len(unseen_msgs)) + 1,
        total_messages=len(all_msgs),
        parent_otel=parent_otel,
    )

    # Merge emitted IDs into session-level tracking
    all_seen = set(session_state.get("all_assistant_message_ids", []))
    all_seen.update(turn.get("assistant_message_ids", []))
    all_seen.update(emitted_ids)
    session_state["all_assistant_message_ids"] = list(all_seen)

    # End the turn trace
    end_time_ns = _timestamp_to_ns((hook_payload or {}).get("timestamp"))
    outputs = {
        "turn_number": turn.get("turn_number"),
        "assistant_message_count": len(all_msgs),
    }
    if is_session_end:
        outputs["session_ended"] = True

    try:
        client.end_trace(
            trace_id=turn["trace_id"],
            outputs=outputs,
            status=SpanStatusCode.OK,
            end_time_ns=_end_time_ns(end_time_ns) if end_time_ns else None,
        )
    except Exception as e:
        print(f"[mlflow_bridge] end_trace for turn {turn.get('turn_number')} failed: {e}", file=sys.stderr)

    # Clear turn from session state
    session_state["current_turn"] = None
    save_session(session_state)


# ---------------------------------------------------------------------------
# Argument parsing and utilities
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
    # Include session-level seen IDs to prevent re-emitting messages from
    # previous turns when the transcript file spans the whole session.
    seen_message_ids.update(ctx.get("_session_seen_ids") or set())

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

    trace_id = ctx.get("trace_id")
    if not trace_id:
        return []

    if parent_otel is None:
        turn_ctx = ctx  # caller must have set up a valid context
        parent_otel, _ = reconstruct_parent(turn_ctx, for_end=False)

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
        child_live = mgr.get_span_from_id(trace_id, child_span_id)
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
                trace_id=trace_id,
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

    ctx = load_session(copilot_session_id, require_turn=False)
    if ctx:
        state_agent_name = ctx.get("agent_name")
        if state_agent_name and not _is_placeholder_agent_name(state_agent_name):
            return state_agent_name

    return env_agent_name or "GenericAgent"


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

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

    if normalized_event == "sessionStart" and not explicit_agent_name:
        # sessionStart with a generic agent: only set the URI; no experiment yet.
        mlflow.set_tracking_uri(DEFAULT_TRACKING_URI)
    else:
        # All other events (or sessionStart with an explicit agent):
        # initialise tracking so traces land in the correct experiment.
        agent_config.initialize_agent_tracking(agent_name)
    client = MlflowClient()

    # ------------------------------------------------------------------
    # sessionStart — initialise session-level state, no trace yet
    # ------------------------------------------------------------------
    if normalized_event == "sessionStart":
        _cleanup_stale_states(client)

        existing = load_session(copilot_session_id, require_turn=False)
        if existing:
            # Session already initialised (e.g. duplicate hook fire).
            # Just update the agent name if we now have a better one.
            updates = {"last_event": "sessionStart", "last_seen_ms": int(time.time() * 1000)}
            if explicit_agent_name:
                updates["agent_name"] = agent_name
            update_session(copilot_session_id, updates)
            return

        _init_session_state(
            copilot_session_id,
            agent_name,
            hook_payload,
            int(time.time() * 1000),
        )

    # ------------------------------------------------------------------
    # userPromptSubmit — finalise previous turn, start new turn trace
    # ------------------------------------------------------------------
    elif normalized_event == "userPromptSubmit":
        session_state = load_session(copilot_session_id, require_turn=False)
        if not session_state:
            # No sessionStart arrived; bootstrap session state now.
            session_state = _init_session_state(
                copilot_session_id,
                agent_name,
                hook_payload,
                int(time.time() * 1000),
            )

        # Update agent name if we now have a better one
        if explicit_agent_name:
            session_state["agent_name"] = agent_name
            agent_name = session_state["agent_name"]
            agent_config.initialize_agent_tracking(agent_name)
            client = MlflowClient()

        # Finalise the previous turn's trace (if any)
        if session_state.get("current_turn") and session_state["current_turn"].get("trace_id"):
            _finalize_current_turn(client, session_state, hook_payload)

        # Start a new turn trace
        turn_number = (session_state.get("turn_count") or 0) + 1
        prompt_text = hook_payload.get("prompt", "")
        _create_turn_trace(client, session_state, turn_number, prompt_text, hook_payload)

    # ------------------------------------------------------------------
    # preToolUse — add tool span under the current turn trace
    # ------------------------------------------------------------------
    elif normalized_event == "preToolUse":
        session_state = load_session(copilot_session_id, require_turn=False)
        if not session_state:
            # No session state at all; nothing to attach to.
            return

        turn = session_state.get("current_turn")
        if not turn or not turn.get("trace_id") or not turn.get("span_id"):
            # No active turn trace; skip this tool span.
            return

        turn_ctx = _get_turn_context(session_state)
        msg_ctx = _build_message_ctx(session_state)
        _reconcile_assistant_message_state(client, msg_ctx)
        _apply_message_ctx(session_state, msg_ctx)

        # Reconstruct parent OTel context ONCE for this process.
        parent_otel, _ = reconstruct_parent(turn_ctx, for_end=False)

        # Emit any unseen assistant messages before the tool span
        transcript_path = (
            hook_payload.get("transcript_path")
            or _get_nested(session_state, "inputs", "transcript_path")
        )
        msg_ctx = _build_message_ctx(session_state)
        all_assistant_messages, unseen_assistant_messages = _get_unseen_assistant_messages(
            msg_ctx,
            transcript_path,
            wait_for_new=True,
        )
        emitted_ids = _emit_assistant_message_spans(
            client,
            {**msg_ctx, "trace_id": turn["trace_id"], "copilot_session_id": copilot_session_id, "agent_name": agent_name},
            unseen_assistant_messages,
            start_index=(len(all_assistant_messages) - len(unseen_assistant_messages)) + 1,
            total_messages=len(all_assistant_messages),
            parent_otel=parent_otel,
        )
        if emitted_ids:
            pending = list(turn.get("assistant_message_pending_ids") or [])
            pending.extend(emitted_ids)
            turn["assistant_message_pending_ids"] = pending
            msg_ctx["assistant_message_pending_ids"] = pending
            _reconcile_assistant_message_state(client, msg_ctx)
            _apply_message_ctx(session_state, msg_ctx)

        # Create the tool child span
        hook_event_time_ns = _timestamp_to_ns(hook_payload.get("timestamp"))
        tool_name = hook_payload.get("tool_name", "unknown")
        child_otel = start_detached_span(
            name=f"tool: {tool_name}",
            parent=parent_otel,
            start_time_ns=hook_event_time_ns,
        )

        if child_otel is None:
            print(f"[mlflow_bridge] Failed to create span for preToolUse.", file=sys.stderr)
        else:
            child_otel.set_attribute(SpanAttributeKey.SPAN_TYPE, SpanType.TOOL)
            child_span_id = format(child_otel.context.span_id, "016x")

            mgr = InMemoryTraceManager.get_instance()
            child_live = mgr.get_span_from_id(turn["trace_id"], child_span_id)

            if child_live:
                child_live.set_inputs(hook_payload)
                child_live.set_attribute("copilot.event", "preToolUse")
                child_live.set_attribute("copilot.session_id", copilot_session_id)
                child_live.set_attribute("copilot.agent", agent_name)
                child_live.set_attribute("copilot.tool_name", tool_name)

                client.end_span(
                    trace_id=turn["trace_id"],
                    span_id=child_span_id,
                    outputs={"tool_name": tool_name},
                    status=SpanStatus(SpanStatusCode.OK),
                    end_time_ns=_end_time_ns(hook_event_time_ns),
                )

        # Persist updated message tracking
        session_state["last_event"] = "preToolUse"
        session_state["last_seen_ms"] = int(time.time() * 1000)
        save_session(session_state)

    # ------------------------------------------------------------------
    # stop — finalise current turn trace, clean up session state
    # ------------------------------------------------------------------
    elif normalized_event == "stop":
        session_state = load_session(copilot_session_id, require_turn=False)
        if not session_state:
            return

        turn = session_state.get("current_turn")
        if not turn or not turn.get("trace_id"):
            # No active turn; nothing to finalize.
            # Keep session state so the next userPromptSubmit can
            # continue the same session with the correct turn_count.
            return

        _finalize_current_turn(client, session_state, hook_payload, is_session_end=True)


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
