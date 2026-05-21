"""
Evaluation harness for Copilot agent skills using mlflow.genai.evaluate.

Prerequisites:
  - MLflow server running:  mlflow server --host 127.0.0.1 --port 5000
  - Claude API key:         export ANTHROPIC_API_KEY=sk-ant-...
  - Dependencies installed: ~/.copilot/evaluations/.env/bin/pip install "mlflow[genai]" anthropic

Run:
  python evaluations/evals.py
  python evaluations/evals.py --agent CodeReviewerAgent
  python evaluations/evals.py --scorer safety relevance
  python evaluations/evals.py --judge anthropic:/claude-haiku-4-5
"""

from __future__ import annotations

import argparse
import importlib
import os
import sys

# ── path setup ────────────────────────────────────────────────────────────────
EVALS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(EVALS_DIR)
HOOKS_SCRIPTS_DIR = os.path.join(ROOT_DIR, "hooks", "scripts")
for d in (EVALS_DIR, HOOKS_SCRIPTS_DIR):
    if d not in sys.path:
        sys.path.insert(0, d)

import mlflow
from tracing_app.config.mlflow_config import DEFAULT_TRACKING_URI, build_experiment_name

# ── judge model ───────────────────────────────────────────────────────────────
# Default to Claude. Override with --judge flag or MLFLOW_GENAI_JUDGE_MODEL env var.
DEFAULT_JUDGE_MODEL = os.environ.get("MLFLOW_GENAI_JUDGE_MODEL", "anthropic:/claude-haiku-4-5")

# ── dataset ───────────────────────────────────────────────────────────────────
# Add / remove rows to expand coverage. Each row's `inputs` keys become the
# keyword arguments passed to predict_fn below.
EVAL_DATASET = [
    {
        "inputs": {"task": "Analyze index.js for security vulnerabilities"},
        "expected_response": "The response should identify potential security issues and suggest fixes.",
    },
    {
        "inputs": {"task": "Generate a React component called HeroSection"},
        "expected_response": "The response should include a working React functional component scaffold.",
    },
    {
        "inputs": {"task": "Explain what the CodeGeneratorSkill does"},
        "expected_response": "The response should describe deterministic scaffold generation.",
    },
    {
        "inputs": {"task": "Write unit tests for the ToolRegistry class"},
        "expected_response": "The response should include pytest-style test cases covering register and invoke.",
    },
]

# ── session dataset builder ───────────────────────────────────────────────────
# Fetches a recorded MLflow session trace and converts its spans into eval rows.
# Each assistant response becomes one row; the preceding user prompt (if
# captured) or the span sequence context is used as the input query.

def build_dataset_from_session(session_id: str) -> list[dict]:
    from mlflow.tracking import MlflowClient

    client = MlflowClient()

    # Search all experiments for this session (metadata filter is client-side)
    exps = client.search_experiments()
    target_trace = None
    for exp in exps:
        try:
            traces = client.search_traces(
                experiment_ids=[exp.experiment_id], max_results=100
            )
            for t in traces:
                meta = dict(t.info.trace_metadata or {})
                if meta.get("mlflow.trace.session") == session_id:
                    target_trace = t
                    break
        except Exception:
            pass
        if target_trace:
            break

    if not target_trace:
        raise ValueError(f"No MLflow trace found for session '{session_id}'. "
                         "Make sure the MLflow server is running and the session was tracked.")

    spans = sorted(target_trace.data.spans, key=lambda s: s.start_time_ns or 0)

    rows: list[dict] = []
    last_prompt_context: str = ""

    for span in spans:
        name: str = span.name or ""

        # Capture user prompt context from userPromptSubmit spans
        if name.startswith("userPromptSubmit"):
            inputs = span.inputs or {}
            if isinstance(inputs, dict):
                last_prompt_context = (
                    inputs.get("prompt") or inputs.get("query") or inputs.get("text") or ""
                )

        # Each assistantResponse span = one eval row
        elif name.startswith("assistantResponse:"):
            response_text = name[len("assistantResponse:"):].strip()

            # Prefer full text from span outputs if available
            outputs = span.outputs or {}
            if isinstance(outputs, dict):
                response_text = (
                    outputs.get("message") or outputs.get("text") or outputs.get("response")
                    or response_text
                )

            rows.append({
                "inputs": {
                    "query": last_prompt_context or f"(turn {len(rows) + 1})",
                    "context": f"session={session_id}",
                },
                "outputs": response_text,
            })

    if not rows:
        raise ValueError(
            f"Session trace found (trace_id={target_trace.info.trace_id}) "
            "but contained no assistantResponse spans to evaluate."
        )

    print(f"[evals] Loaded {len(rows)} assistant responses from session {session_id[:8]}…")
    return rows


# ── predict function ──────────────────────────────────────────────────────────
# Used when running against synthetic EVAL_DATASET (no --session flag).
# Calls run_agent_workflow and returns the agent's output as a plain string.

def predict(task: str) -> str:
    from main import run_agent_workflow  # local import to keep startup fast

    result = run_agent_workflow(agent_name=AGENT_NAME, task_input=task)
    return result.get("summary", str(result))


# ── scorers ───────────────────────────────────────────────────────────────────
# Each scorer accepts model= to override the judge LLM.
# The anthropic:/ prefix routes through MLflow's Anthropic integration.
def build_scorers(names: list[str], judge_model: str, extra_guidelines: list[tuple[str, str]] | None = None):
    from mlflow.genai.scorers import Guidelines, RelevanceToQuery, Safety  # type: ignore

    all_scorers = {
        "safety": Safety(model=judge_model),
        "relevance": RelevanceToQuery(model=judge_model),
        "conciseness": Guidelines(
            name="conciseness",
            guidelines="Responses must be concise — no more than 3 sentences.",
            model=judge_model,
        ),
        "actionable": Guidelines(
            name="actionable",
            guidelines="Responses must include at least one concrete next step or code example.",
            model=judge_model,
        ),
        "no_hallucination": Guidelines(
            name="no_hallucination",
            guidelines="Responses must not invent file names, class names, or API methods that were not mentioned in the task.",
            model=judge_model,
        ),
        "professional_tone": Guidelines(
            name="professional_tone",
            guidelines="Responses must use professional, clear language — no slang, filler words, or excessive hedging.",
            model=judge_model,
        ),
        "complete": Guidelines(
            name="complete",
            guidelines="Responses must fully answer the question without trailing off or leaving key steps unaddressed.",
            model=judge_model,
        ),
    }

    scorers = [all_scorers[n] for n in names if n in all_scorers]

    # Add ad-hoc guidelines passed via --guideline "name:text"
    for name, text in (extra_guidelines or []):
        scorers.append(Guidelines(name=name, guidelines=text, model=judge_model))

    return scorers


# ── main ──────────────────────────────────────────────────────────────────────
def main(agent_name: str, scorer_names: list[str], judge_model: str, session_id: str | None, extra_guidelines: list[tuple[str, str]] | None = None, active_dataset: list[dict] | None = None) -> None:
    active_dataset = active_dataset or EVAL_DATASET
    if not os.environ.get("ANTHROPIC_API_KEY") and judge_model.startswith("anthropic:/"):
        print("[evals] ERROR: ANTHROPIC_API_KEY is not set.")
        print("  export ANTHROPIC_API_KEY=sk-ant-...")
        sys.exit(1)

    mlflow.set_tracking_uri(DEFAULT_TRACKING_URI)
    mlflow.set_experiment(build_experiment_name(agent_name))

    scorers = build_scorers(scorer_names, judge_model, extra_guidelines)
    if not scorers:
        print(f"[evals] No valid scorers in {scorer_names}. Choices: safety, relevance, conciseness, actionable, no_hallucination, professional_tone, complete")
        sys.exit(1)

    print(f"[evals] Agent:   {agent_name}")
    print(f"[evals] Judge:   {judge_model}")
    print(f"[evals] Scorers: {[s.name for s in scorers]}")  # type: ignore[attr-defined]

    if session_id:
        # Score real recorded responses — no predict_fn needed
        print(f"[evals] Session: {session_id}")
        data = build_dataset_from_session(session_id)
        results = mlflow.genai.evaluate(data=data, scorers=scorers)  # type: ignore[attr-defined]
    else:
        # If the dataset rows already have 'outputs', score them directly (golden-dataset mode).
        # If they only have 'inputs', call predict_fn to generate outputs first.
        has_outputs = all("outputs" in row for row in active_dataset)
        if has_outputs:
            print("[evals] Mode: golden-dataset (scoring pre-populated outputs)")
            results = mlflow.genai.evaluate(  # type: ignore[attr-defined]
                data=active_dataset,
                scorers=scorers,
            )
        else:
            print("[evals] Mode: synthetic (calling predict_fn)")
            results = mlflow.genai.evaluate(  # type: ignore[attr-defined]
                data=active_dataset,
                predict_fn=predict,
                scorers=scorers,
            )

    print("\n[evals] Results summary:")
    for attr in ("metrics", "tables", "artifacts"):
        val = getattr(results, attr, None)
        if val is not None:
            print(f"  {attr}: {val}")
    print(f"\n[evals] Open the MLflow UI: {DEFAULT_TRACKING_URI}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run MLflow GenAI evaluations for a Copilot agent.")
    parser.add_argument("--agent", default="CodeReviewerAgent", help="Agent name (maps to experiment)")
    parser.add_argument(
        "--scorer",
        nargs="+",
        default=["safety", "relevance", "actionable"],
        metavar="SCORER",
        help="Scorers to use: safety relevance conciseness actionable no_hallucination",
    )
    parser.add_argument(
        "--judge",
        default=DEFAULT_JUDGE_MODEL,
        metavar="MODEL",
        help="Judge model URI (default: anthropic:/claude-haiku-4-5). Examples: anthropic:/claude-3-5-sonnet-20241022  openai:/gpt-4o",
    )
    parser.add_argument(
        "--session",
        default=None,
        metavar="SESSION_ID",
        help="Evaluate a recorded session trace instead of running predict_fn. "
             "Example: --session a1909a76-0606-4a1b-9073-d09c0b9709d8",
    )
    parser.add_argument(
        "--guideline",
        nargs="+",
        default=[],
        metavar="NAME:TEXT",
        help="Add an ad-hoc Guidelines scorer. Format: 'name:guideline text'. "
             "Example: --guideline 'empathy:Responses must acknowledge the user\\'s frustration before offering a solution.'",
    )
    parser.add_argument(
        "--task",
        default=None,
        metavar="TASK",
        help="Load dataset, scorers, and guidelines from tasks/<name>.py. "
             "Choices: build_component  figma_implement  setup_project  run_onboarding  "
             "content_migration  diagnostics  project_management  design_system_sync",
    )
    args = parser.parse_args()

    AGENT_NAME = args.agent

    # Parse --guideline "name:rule text" pairs
    extra_guidelines: list[tuple[str, str]] = []
    for g in (args.guideline or []):
        if ":" in g:
            gname, _, gtext = g.partition(":")
            extra_guidelines.append((gname.strip(), gtext.strip()))
        else:
            print(f"[evals] Skipping --guideline '{g}' — expected format: 'name:guideline text'")

    # Load task module if --task provided
    active_dataset = None
    if args.task:
        try:
            mod = importlib.import_module(f"tasks.{args.task}")
        except ModuleNotFoundError:
            print(f"[evals] ERROR: No task file found at tasks/{args.task}.py")
            print("  Available tasks: build_component  figma_implement  setup_project  "
                  "run_onboarding  content_migration  diagnostics  project_management  design_system_sync")
            sys.exit(1)

        active_dataset = getattr(mod, "DATASET", None)
        task_scorers = getattr(mod, "SCORERS", [])
        task_guidelines = getattr(mod, "GUIDELINES", [])
        task_agent = getattr(mod, "AGENT", None)

        # Task values are defaults — CLI flags still override
        if task_scorers and args.scorer == ["safety", "relevance", "actionable"]:
            args.scorer = task_scorers
        extra_guidelines = task_guidelines + extra_guidelines
        if task_agent and args.agent == "CodeReviewerAgent":
            args.agent = task_agent

        print(f"[evals] Task:    {args.task}")

    main(
        agent_name=args.agent,
        scorer_names=args.scorer,
        judge_model=args.judge,
        session_id=args.session,
        extra_guidelines=extra_guidelines,
        active_dataset=active_dataset,
    )
