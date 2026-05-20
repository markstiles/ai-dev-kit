from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Mapping

from mlflow.entities import SpanStatusCode, SpanType

from tracing_app.config.mlflow_config import get_client
from tracing_app.telemetry.context_manager import (
    ensure_payload_has_tracing_context,
    finish_started_span,
    inject_tracing_context,
    safe_start_subagent_span,
)


BASE_TRACING_CONTEXT_SCHEMA = {
    "type": "object",
    "description": "Explicit cross-process tracing payload from the caller.",
    "properties": {
        "trace_id": {"type": "string"},
        "parent_span_id": {"type": "string"},
        "experiment_id": {"type": "string"},
        "session_id": {"type": "string"},
        "agent_name": {"type": "string"},
        "definition_source": {"type": "string"},
    },
}


class BaseSkill(ABC):
    name = "base_skill"
    definition_source = "markdown_agent_md"
    isolated_span_name = "subagent_isolated_execution"
    span_type = SpanType.AGENT
    input_schema = {
        "type": "object",
        "properties": {
            "tracing_context": BASE_TRACING_CONTEXT_SCHEMA,
        },
        "required": ["tracing_context"],
    }

    def __init__(self, agent_name: str):
        self.agent_name = agent_name
        self.client = get_client(agent_name)

    def execute(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        normalized_payload = ensure_payload_has_tracing_context(payload)
        started_span, trace_id, span_id = safe_start_subagent_span(
            self.client,
            self.isolated_span_name,
            normalized_payload,
            span_type=self.span_type,
            extra_tags={
                "skill.name": self.name,
                "copilot.agent": self.agent_name,
            },
        )
        child_payload = inject_tracing_context(
            normalized_payload,
            trace_id=trace_id,
            parent_span_id=span_id,
            experiment_id=started_span.experiment_id,
            session_id=normalized_payload.get("tracing_context", {}).get("session_id"),
            agent_name=self.agent_name,
            definition_source=self.definition_source,
        )

        try:
            result = self.run(child_payload)
        except Exception as exc:
            finish_started_span(
                self.client,
                started_span,
                outputs={"status": "failed", "error": str(exc), "skill_name": self.name},
                status_code=SpanStatusCode.ERROR,
            )
            raise

        finish_started_span(
            self.client,
            started_span,
            outputs={"status": "completed", "skill_name": self.name},
            status_code=SpanStatusCode.OK,
        )
        return result

    @abstractmethod
    def run(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        raise NotImplementedError