from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Mapping

from mlflow.entities import SpanStatusCode, SpanType

from tracing_app.config.mlflow_config import get_client
from tracing_app.telemetry.context_manager import (
    ensure_payload_has_tracing_context,
    finish_started_span,
    inject_tracing_context,
    safe_start_subagent_span,
)


ToolHandler = Callable[[dict[str, Any]], dict[str, Any]]


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    handler: ToolHandler
    input_schema: dict[str, Any]
    definition_source: str = "markdown_agent_md"


def validate_tool_contract(input_schema: Mapping[str, Any]) -> None:
    properties = input_schema.get("properties", {})
    if not isinstance(properties, Mapping) or "tracing_context" not in properties:
        raise ValueError("Tool schema must declare a tracing_context property.")


class ToolRegistry:
    def __init__(self, agent_name: str):
        self.agent_name = agent_name
        self.client = get_client(agent_name)
        self._tools: dict[str, ToolDefinition] = {}

    def register(self, tool_definition: ToolDefinition) -> None:
        validate_tool_contract(tool_definition.input_schema)
        self._tools[tool_definition.name] = tool_definition

    def register_skill(self, tool_name: str, skill: Any) -> None:
        self.register(
            ToolDefinition(
                name=tool_name,
                handler=skill.execute,
                input_schema=skill.input_schema,
                definition_source=skill.definition_source,
            )
        )

    def invoke(self, tool_name: str, payload: Mapping[str, Any]) -> dict[str, Any]:
        tool_definition = self._tools[tool_name]
        normalized_payload = ensure_payload_has_tracing_context(payload)
        started_span, trace_id, span_id = safe_start_subagent_span(
            self.client,
            f"tool_call: {tool_name}",
            normalized_payload,
            span_type=SpanType.TOOL,
            extra_tags={
                "tool.name": tool_name,
                "tool.definition_source": tool_definition.definition_source,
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
            definition_source=tool_definition.definition_source,
        )

        try:
            result = tool_definition.handler(child_payload)
        except Exception as exc:
            finish_started_span(
                self.client,
                started_span,
                outputs={"status": "failed", "error": str(exc), "tool_name": tool_name},
                status_code=SpanStatusCode.ERROR,
            )
            raise

        finish_started_span(
            self.client,
            started_span,
            outputs={"status": "completed", "tool_name": tool_name},
            status_code=SpanStatusCode.OK,
        )
        return result