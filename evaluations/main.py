import sys
import os
from mlflow.entities import SpanStatusCode, SpanType
from mlflow.tracking import MlflowClient

# 1. Find the current evaluations directory (.github/evaluations)
EVALUATIONS_DIR = os.path.dirname(os.path.abspath(__file__))

# 2. Go up one level to find the .github directory
GITHUB_DIR = os.path.dirname(EVALUATIONS_DIR)
if EVALUATIONS_DIR not in sys.path:
    sys.path.insert(0, EVALUATIONS_DIR)

# 3. Locate the scripts folder directly inside .github/hooks/scripts/
HOOKS_SCRIPT_DIR = os.path.join(GITHUB_DIR, "hooks", "scripts")

# 4. Inject the path so Python can find agent_config.py seamlessly
if HOOKS_SCRIPT_DIR not in sys.path:
    sys.path.insert(0, HOOKS_SCRIPT_DIR)

import agent_config
from mlflow.tracing.trace_manager import InMemoryTraceManager
from tracing_app.orchestrator.tool_registry import ToolRegistry
from tracing_app.skills.code_generator import CodeGeneratorSkill
from tracing_app.telemetry.context_manager import (
    build_tracing_context,
    finish_started_span,
    get_experiment_id_for_trace,
    safe_start_subagent_span,
)


def run_agent_workflow(agent_name: str, task_input: str):
    """
    Executes a stateless tool path using explicit tracing_context payloads.
    """
    agent_config.initialize_agent_tracking(agent_name)
    client = MlflowClient()

    root = client.start_trace(
        name="Main Agent Session",
        span_type=SpanType.AGENT,
        inputs={"task": task_input},
        attributes={
            "copilot.agent": agent_name,
            "execution_mode": "isolated_context",
        },
    )
    experiment_id = get_experiment_id_for_trace(root.trace_id)

    # Set session/user as trace metadata (not tags) for the Sessions UI
    session_id = "local-test-session"
    mgr = InMemoryTraceManager.get_instance()
    with mgr.get_trace(root.trace_id) as trace:
        trace.info.trace_metadata["mlflow.trace.session"] = session_id
        trace.info.trace_metadata["mlflow.trace.user"] = agent_name

    tracing_context = build_tracing_context(
        trace_id=root.trace_id,
        parent_span_id=root.span_id,
        experiment_id=experiment_id,
        session_id=session_id,
        agent_name=agent_name,
    )

    planning_span, _, _ = safe_start_subagent_span(
        client,
        "internal_orchestrator_reasoning",
        {"task": task_input, "tracing_context": tracing_context},
        span_type=SpanType.AGENT,
        extra_tags={"orchestrator.phase": "planning"},
    )
    finish_started_span(
        client,
        planning_span,
        outputs={"status": "completed", "summary": "prepared_tool_call"},
        status_code=SpanStatusCode.OK,
    )

    registry = ToolRegistry(agent_name)
    registry.register_skill("execute_code_generation_subagent", CodeGeneratorSkill(agent_name))
    processed_result = registry.invoke(
        "execute_code_generation_subagent",
        {
            "task": task_input,
            "target_language": "python",
            "tracing_context": tracing_context,
        },
    )

    client.end_trace(
        trace_id=root.trace_id,
        outputs={"status": "test_passed", "output": processed_result["summary"]},
        status=SpanStatusCode.OK,
    )
    return processed_result

if __name__ == "__main__":
    # Test execution invocation
    run_agent_workflow(agent_name="CodeReviewerAgent", task_input="Analyze index.js")
