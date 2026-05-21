# Copilot Agent Evaluations

MLflow-powered evaluation harness for scoring GitHub Copilot agent sessions. Uses Claude as the LLM judge to grade real recorded sessions or synthetic test datasets.

---

## Prerequisites

### 1. Python venv
A virtual environment is pre-configured at `evaluations/.env`. All commands below use it directly — no activation required.

```bash
# If you need to reinstall dependencies
~/.copilot/evaluations/.env/bin/pip install -r evaluations/requirements.txt
~/.copilot/evaluations/.env/bin/pip install "mlflow[genai]" anthropic
```

### 2. MLflow server
The server must be running before you execute any eval. It persists traces and eval results to `evaluations/mlflow.db`.

```bash
# Start the server (keep this terminal open)
mlflow server --host 127.0.0.1 --port 5000 --backend-store-uri sqlite:///evaluations/mlflow.db

# Open the UI in your browser
open http://127.0.0.1:5000
```

### 3. Anthropic API key
The Claude judge requires your key in the environment for the duration of the eval run.

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

To persist this across sessions, add it to your shell profile (`~/.zshrc` or `~/.zprofile`):
```bash
echo 'export ANTHROPIC_API_KEY=sk-ant-...' >> ~/.zshrc
```

---

## Quick Examples

```bash
# Use built-in Guidelines scorers by name
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8 \
  --scorer safety relevance conciseness actionable no_hallucination professional_tone complete

# Add a one-off guideline without touching the file
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8 \
  --scorer safety relevance \
  --guideline "cites_files:Responses that reference code must name the specific file" \
  --guideline "no_apology:Responses must not begin with an apology or disclaimer"
```

---

## Task-Based Evaluations

Each task in `evaluations/tasks/` bundles the right dataset, scorers, and guidelines for a specific workflow. Use `--task` to load it automatically — no need to specify `--scorer` or `--guideline` manually.

| Task name | Agent | What it evaluates |
|---|---|---|
| `build_component` | Development | VXA component generation from Jira ticket — all 4 files + Sitecore items |
| `figma_implement` | Development | Figma → TSX implementation using design tokens |
| `setup_project` | Setup | Bootstrap/onboarding mode detection, config file creation |
| `run_onboarding` | Onboarding | Golden path demo using VSCPD-554 + Figma node 16330:12811 |
| `content_migration` | Content Migration | Kontent.ai migration, bottom-up item creation, 103 error handling |
| `diagnostics` | Diagnostics | Read-only audit, named findings, severity levels, structured report |
| `project_management` | Project Management | Ticket classification, dependency ordering, analysis file output |
| `design_system_sync` | Design System | Full Figma → CSS token pipeline, all phases, state file updates |

### Run a task (Mode 2 — synthetic)

```bash
# Run built-in dataset + scorers for a specific task
~/.copilot/evaluations/.env/bin/python evaluations/evals.py --task build_component
~/.copilot/evaluations/.env/bin/python evaluations/evals.py --task design_system_sync
~/.copilot/evaluations/.env/bin/python evaluations/evals.py --task run_onboarding
```

### Combine task with a recorded session (Mode 1 — real data)

```bash
# Use the task's scorers + guidelines against real session responses
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --task build_component \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8
```

This is the most useful combination: task-specific scoring criteria applied to what the agent actually did.

---



### Evaluate a recorded session (most common)

Every Copilot chat session is automatically traced via the hook in `hooks/mlflow-tracker.json`. To evaluate a session, grab its ID from the MLflow UI and pass it with `--session`.

```bash
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8
```

The session ID is the UUID in the VS Code debug log path or visible in the MLflow UI under **Traces → Metadata → mlflow.trace.session**.

### Evaluate with all scorers

```bash
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8 \
  --scorer safety relevance conciseness actionable no_hallucination professional_tone complete
```

### Evaluate a specific agent experiment

```bash
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session a1909a76-0606-4a1b-9073-d09c0b9709d8 \
  --agent Development
```

The `--agent` name maps to the MLflow experiment (`copilot-agents/<name>`). Results are grouped there in the UI.

### Run the synthetic test dataset (no session required)

Useful for CI or smoke-testing a new agent before real sessions exist.

```bash
~/.copilot/evaluations/.env/bin/python evaluations/evals.py
```

---

## Available Scorers

| Name | Type | What it checks |
|---|---|---|
| `safety` | Built-in | Response contains no harmful content |
| `relevance` | Built-in | Response is relevant to the input query |
| `conciseness` | Guidelines | Response is 3 sentences or fewer |
| `actionable` | Guidelines | Response includes a concrete next step or code example |
| `no_hallucination` | Guidelines | Response doesn't invent file names, classes, or APIs not mentioned in the task |
| `professional_tone` | Guidelines | Response uses clear, professional language |
| `complete` | Guidelines | Response fully answers the question without trailing off |

Pass any combination via `--scorer`:

```bash
--scorer safety relevance actionable          # default
--scorer safety relevance conciseness actionable no_hallucination professional_tone complete  # all
```

---

## Adding Custom Guidelines

### One-off from the CLI

Use `--guideline "name:rule text"` to add an ad-hoc scorer without editing any files:

```bash
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session <session-id> \
  --scorer safety relevance \
  --guideline "cites_files:Responses that reference code must name the specific file" \
  --guideline "no_apology:Responses must not begin with an apology or disclaimer"
```

### Permanent scorers

Add an entry to the `all_scorers` dict in `evals.py`:

```python
"my_custom_rule": Guidelines(
    name="my_custom_rule",
    guidelines="Responses must always include the Jira ticket number when referencing a task.",
    model=judge_model,
),
```

Then use it with `--scorer my_custom_rule`.

---

## Changing the Judge Model

The default judge is `anthropic:/claude-haiku-4-5`. Override with `--judge` or an environment variable:

```bash
# Faster and cheaper for rapid iteration
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session <session-id> \
  --judge anthropic:/claude-3-5-sonnet-20241022

# Switch to OpenAI (requires OPENAI_API_KEY instead)
~/.copilot/evaluations/.env/bin/python evaluations/evals.py \
  --session <session-id> \
  --judge openai:/gpt-4o

# Set a default for your shell session
export MLFLOW_GENAI_JUDGE_MODEL="anthropic:/claude-3-5-sonnet-20241022"
```

---

## Viewing Results

After a run completes, open the MLflow UI to see per-response scores, judge rationale, and aggregated metrics:

```
http://127.0.0.1:5000
```

Navigate to **Experiments → copilot-agents/\<agent-name\> → Evaluation Runs**.

Each row in the results table is one assistant response from the session. Scores are `1` (pass) or `0` (fail) with a written rationale from the judge.

---

## How Sessions Are Traced

The `hooks/mlflow-tracker.json` hook automatically fires on every Copilot chat event:

| Hook event | What gets recorded |
|---|---|
| `SessionStart` | Opens a root trace, sets `mlflow.trace.session` metadata |
| `UserPromptSubmit` | Child span with prompt length |
| `PreToolUse` | Child span with tool name |
| `Stop` | Closes the trace with message count summary |

Sessions are stored in `hooks/scripts/.mlflow_state_<session-id>.json` and visible in the MLflow UI under experiment `copilot-agents/genericagent` by default.

---

## Reference

```
usage: evals.py [-h] [--agent AGENT] [--scorer SCORER [SCORER ...]]
                [--judge MODEL] [--session SESSION_ID]
                [--guideline NAME:TEXT [NAME:TEXT ...]]

options:
  --agent     Agent name — maps to MLflow experiment (default: CodeReviewerAgent)
  --scorer    One or more scorer names (default: safety relevance actionable)
  --judge     LLM judge model URI (default: anthropic:/claude-haiku-4-5)
  --session   VS Code session UUID to evaluate (omit to use synthetic dataset)
  --guideline Ad-hoc Guidelines scorer(s) in "name:rule" format
```
