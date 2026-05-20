from __future__ import annotations

from typing import Any, Mapping

from tracing_app.skills.base_skill import BASE_TRACING_CONTEXT_SCHEMA, BaseSkill


class CodeGeneratorSkill(BaseSkill):
    name = "code_generator"
    input_schema = {
        "type": "object",
        "properties": {
            "task": {"type": "string", "description": "Work item for deterministic generation."},
            "target_language": {"type": "string", "description": "Requested output language."},
            "tracing_context": BASE_TRACING_CONTEXT_SCHEMA,
        },
        "required": ["task", "target_language", "tracing_context"],
    }

    def run(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        task = str(payload.get("task", ""))
        target_language = str(payload.get("target_language", "python"))
        normalized_name = "_".join(task.lower().split()) or "generated_artifact"
        return {
            "status": "generated",
            "artifact_name": normalized_name,
            "target_language": target_language,
            "definition_source": self.definition_source,
            "summary": f"Generated deterministic scaffold for: {task}",
        }