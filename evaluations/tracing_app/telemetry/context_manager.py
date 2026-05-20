from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any, Mapping

from mlflow.entities import SpanStatus, SpanStatusCode, SpanType, TraceInfo
from mlflow.entities.span import LiveSpan
from mlflow.entities.trace_location import (
    MlflowExperimentLocation,
    TraceLocation,
    TraceLocationType,
)
from mlflow.entities.trace_state import TraceState
from mlflow.tracing.constant import SpanAttributeKey
from mlflow.tracing.provider import _get_tracer, start_detached_span
from mlflow.tracing.trace_manager import InMemoryTraceManager
from opentelemetry.sdk.trace import _Span as OTelSpan
from opentelemetry.trace import SpanContext, TraceFlags


DEFAULT_EXECUTION_MODE = "isolated_context"
DEFAULT_DEFINITION_SOURCE = "markdown_agent_md"


@dataclass(frozen=True)
class StartedSpan:
    trace_id: str
    span_id: str
    experiment_id: str | None
    is_fallback_root: bool = False


def build_tracing_context(
    *,
    trace_id: str,
    parent_span_id: str,
    experiment_id: str | None,
    session_id: str | None = None,
    agent_name: str | None = None,
    definition_source: str = DEFAULT_DEFINITION_SOURCE,
) -> dict[str, Any]:
    context = {
        "trace_id": trace_id,
        "parent_span_id": parent_span_id,
        "experiment_id": experiment_id,
        "session_id": session_id,
        "agent_name": agent_name,
        "definition_source": definition_source,
    }
    return {key: value for key, value in context.items() if value not in (None, "")}


def ensure_payload_has_tracing_context(payload: Mapping[str, Any] | None) -> dict[str, Any]:
    normalized = dict(payload or {})
    tracing_context = normalized.get("tracing_context")
    if not isinstance(tracing_context, Mapping):
        normalized["tracing_context"] = {}
        return normalized
    normalized["tracing_context"] = dict(tracing_context)
    return normalized


def extract_tracing_context(payload: Mapping[str, Any] | None) -> dict[str, Any]:
    normalized = ensure_payload_has_tracing_context(payload)
    return dict(normalized.get("tracing_context", {}))


def inject_tracing_context(
    payload: Mapping[str, Any] | None,
    *,
    trace_id: str,
    parent_span_id: str,
    experiment_id: str | None,
    session_id: str | None = None,
    agent_name: str | None = None,
    definition_source: str = DEFAULT_DEFINITION_SOURCE,
) -> dict[str, Any]:
    enriched = dict(payload or {})
    enriched["tracing_context"] = build_tracing_context(
        trace_id=trace_id,
        parent_span_id=parent_span_id,
        experiment_id=experiment_id,
        session_id=session_id,
        agent_name=agent_name,
        definition_source=definition_source,
    )
    return enriched


def get_experiment_id_for_trace(trace_id: str) -> str | None:
    manager = InMemoryTraceManager.get_instance()
    try:
        with manager.get_trace(trace_id) as trace:
            return trace.info.trace_location.mlflow_experiment.experiment_id
    except Exception:
        return None


def reconstruct_parent_span(
    tracing_context: Mapping[str, Any],
    *,
    parent_name: str | None = None,
    parent_inputs: Mapping[str, Any] | None = None,
    parent_attributes: Mapping[str, Any] | None = None,
    start_time_ms: int | None = None,
    for_end: bool = False,
) -> tuple[OTelSpan, LiveSpan]:
    trace_id = str(tracing_context["trace_id"])
    span_id = str(tracing_context["parent_span_id"])
    experiment_id = str(tracing_context["experiment_id"])

    otel_trace_id = int(trace_id.replace("tr-", ""), 16)
    otel_span_id = int(span_id, 16)
    trace_info = TraceInfo(
        trace_id=trace_id,
        trace_location=TraceLocation(
            type=TraceLocationType.MLFLOW_EXPERIMENT,
            mlflow_experiment=MlflowExperimentLocation(experiment_id=experiment_id),
        ),
        request_time=start_time_ms or int(time.time() * 1000),
        state=TraceState.IN_PROGRESS,
    )

    span_ctx = SpanContext(
        trace_id=otel_trace_id,
        span_id=otel_span_id,
        is_remote=False,
        trace_flags=TraceFlags(TraceFlags.SAMPLED),
    )
    tracer = _get_tracer(__name__)
    otel_span = OTelSpan(
        name=parent_name or tracing_context.get("session_name", "stateless-parent"),
        context=span_ctx,
        attributes={SpanAttributeKey.REQUEST_ID: json.dumps(trace_id)},
        span_processor=tracer.span_processor,
    )
    if for_end:
        otel_span.start()

    live_span = LiveSpan(otel_span, trace_id, SpanType.AGENT)
    if parent_inputs:
        live_span.set_inputs(dict(parent_inputs))
    for key, value in dict(parent_attributes or {}).items():
        live_span.set_attribute(key, value)

    manager = InMemoryTraceManager.get_instance()
    manager.register_trace(otel_trace_id, trace_info)
    manager.register_span(live_span)
    return otel_span, live_span


def _set_baseline_tags(
    client: Any,
    *,
    trace_id: str,
    span_id: str,
    definition_source: str,
    context_status: str,
    extra_tags: Mapping[str, Any] | None = None,
) -> None:
    del client
    live_span = InMemoryTraceManager.get_instance().get_span_from_id(trace_id, span_id)
    if not live_span:
        return

    live_span.set_attribute("execution_mode", DEFAULT_EXECUTION_MODE)
    live_span.set_attribute("subagent.definition_source", definition_source)
    live_span.set_attribute("context_status", context_status)
    for key, value in dict(extra_tags or {}).items():
        live_span.set_attribute(key, value)


def safe_start_subagent_span(
    client: Any,
    name: str,
    payload: Mapping[str, Any],
    *,
    span_type: str = SpanType.AGENT,
    parent_name: str | None = None,
    parent_inputs: Mapping[str, Any] | None = None,
    parent_attributes: Mapping[str, Any] | None = None,
    start_time_ms: int | None = None,
    extra_tags: Mapping[str, Any] | None = None,
) -> tuple[StartedSpan, str, str]:
    normalized_payload = ensure_payload_has_tracing_context(payload)
    context = extract_tracing_context(normalized_payload)
    definition_source = str(context.get("definition_source", DEFAULT_DEFINITION_SOURCE))

    if not context.get("trace_id") or not context.get("parent_span_id") or not context.get("experiment_id"):
        fallback_span = client.start_trace(name=f"fallback_root_{name}", span_type=span_type, inputs=normalized_payload)
        experiment_id = get_experiment_id_for_trace(fallback_span.trace_id)
        _set_baseline_tags(
            client,
            trace_id=fallback_span.trace_id,
            span_id=fallback_span.span_id,
            definition_source=definition_source,
            context_status="orphaned_fallback",
            extra_tags=extra_tags,
        )
        started = StartedSpan(
            trace_id=fallback_span.trace_id,
            span_id=fallback_span.span_id,
            experiment_id=experiment_id,
            is_fallback_root=True,
        )
        return started, started.trace_id, started.span_id

    manager = InMemoryTraceManager.get_instance()
    existing_parent = manager.get_span_from_id(
        str(context["trace_id"]),
        str(context["parent_span_id"]),
    )
    if existing_parent is not None:
        parent_otel = existing_parent._span
    else:
        parent_otel, _ = reconstruct_parent_span(
            context,
            parent_name=parent_name,
            parent_inputs=parent_inputs,
            parent_attributes=parent_attributes,
            start_time_ms=start_time_ms,
        )
    child_otel = start_detached_span(name=name, parent=parent_otel)
    if child_otel is None:
        fallback_span = client.start_trace(name=f"fallback_root_{name}", span_type=span_type, inputs=normalized_payload)
        experiment_id = get_experiment_id_for_trace(fallback_span.trace_id)
        _set_baseline_tags(
            client,
            trace_id=fallback_span.trace_id,
            span_id=fallback_span.span_id,
            definition_source=definition_source,
            context_status="orphaned_fallback",
            extra_tags=extra_tags,
        )
        started = StartedSpan(
            trace_id=fallback_span.trace_id,
            span_id=fallback_span.span_id,
            experiment_id=experiment_id,
            is_fallback_root=True,
        )
        return started, started.trace_id, started.span_id

    child_otel.set_attribute(SpanAttributeKey.SPAN_TYPE, span_type)
    span_id = format(child_otel.context.span_id, "016x")
    child_live = manager.get_span_from_id(context["trace_id"], span_id)
    if child_live:
        child_live.set_inputs(normalized_payload)

    _set_baseline_tags(
        client,
        trace_id=context["trace_id"],
        span_id=span_id,
        definition_source=definition_source,
        context_status="propagated",
        extra_tags=extra_tags,
    )
    started = StartedSpan(
        trace_id=str(context["trace_id"]),
        span_id=span_id,
        experiment_id=str(context["experiment_id"]),
        is_fallback_root=False,
    )
    return started, started.trace_id, started.span_id


def finish_started_span(
    client: Any,
    started_span: StartedSpan,
    *,
    outputs: Mapping[str, Any],
    status_code: str = SpanStatusCode.OK,
) -> None:
    if started_span.is_fallback_root:
        client.end_trace(
            trace_id=started_span.trace_id,
            outputs=dict(outputs),
            status=status_code,
        )
        return

    client.end_span(
        trace_id=started_span.trace_id,
        span_id=started_span.span_id,
        outputs=dict(outputs),
        status=SpanStatus(status_code),
    )