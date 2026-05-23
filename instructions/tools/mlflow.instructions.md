---
applyTo: "hooks/**"
description: "Guidelines for the opt-in MLflow tracing system used to evaluate Copilot hooks, stateless tools, and isolated skills in this repo. Covers the relocated evaluation app, maintenance rules, and diagnosis workflow."
---

# MLflow Tracing for Evaluation and Hook Testing

## 1. Scope and Activation Model

This repo's MLflow tracing is an **evaluation system**, not a required production runtime dependency.

- Agents, skills, and hook scripts must continue to work when tracing is off.
- Hook-based tracing is toggled by the presence of `hooks/mlflow-tracker.json`.
- The repository-default disabled state is `hooks/mlflow-tracker.json.disabled`.
- When you enable tracing, you rename `hooks/mlflow-tracker.json.disabled` to `hooks/mlflow-tracker.json`. When you disable tracing, you rename it back.
- Use tracing only when you are validating behavior after changes, debugging broken trace lineage, or checking hook/span structure.

## 2. Current File Layout

The evaluation app now lives under `evaluations/` in this shared `.copilot` repo.

| Path | Purpose |
|---|---|
| `evaluations/main.py` | Local end-to-end evaluation harness for a deterministic traced workflow |
| `evaluations/tracing_app/config/mlflow_config.py` | Tracking URI and experiment bootstrap helpers |
| `evaluations/tracing_app/telemetry/context_manager.py` | Explicit tracing context helpers and detached span lifecycle helpers |
| `evaluations/tracing_app/orchestrator/tool_registry.py` | Tool contract enforcement and traced tool invocation |
| `evaluations/tracing_app/skills/base_skill.py` | Base class for traced isolated skills |
| `evaluations/tracing_app/skills/code_generator.py` | Example deterministic evaluation skill |
| `hooks/mlflow-tracker.json.disabled` | Default-off hook definition checked into the repo |
| `hooks/mlflow-tracker.json` | Active hook definition; only present when tracing is enabled |
| `hooks/scripts/mlflow_bridge.py` | Hook bridge invoked per event |
| `hooks/scripts/agent_config.py` | Shared hook-side tracking bootstrap |
| `hooks/scripts/.mlflow_state_<session_id>.json` | Per-session reconstruction state written by the bridge |

## 3. Current Environment Specifics

- OS assumptions in this repo are currently Windows-first for diagnosis examples.
- MLflow tracking URI defaults to `http://localhost:5000`.
- Experiment naming convention is `copilot-agents/<normalized_agent_name>`.
- The preferred local Python environment for evaluation work is `evaluations/.env`.
- Because this repo is inherited globally, hook commands should resolve from `$HOME/.copilot` instead of assuming the active project workspace contains these files.
- Agent-scoped `SessionStart` hooks stamp `COPILOT_AGENT_NAME`, and that identity is recorded whenever the active hook file is enabled.

## 4. How the Tracing System Works

GitHub Copilot hook events run in separate Python processes. Each conversational turn produces its own MLflow trace. All traces for a conversation share the same `mlflow.trace.session` tag so they appear grouped in the MLflow Sessions UI.

The bridge uses this model:

1. `sessionStart` initialises session-level state (agent name, experiment, turn counter). **No trace is created yet.**
2. `userPromptSubmit` finalises the previous turn's trace (if any), then starts a **new trace** for the current turn. The root span of the trace captures the user prompt.
3. `preToolUse` adds tool child spans under the current turn's trace by reconstructing the parent in `InMemoryTraceManager` and calling `start_detached_span(parent=...)`.
4. `stop` finalises the current turn's trace and removes the session state file.
5. Stale state files are cleaned up during the next `sessionStart`.

The practical trace shape is:

```text
Session: <session_id>  (MLflow session grouping)
├── Trace: Turn 1  (trace_id_1)
│   └── Turn 1: <prompt preview>
│       ├── tool: file_search
│       ├── tool: list_dir
│       └── assistantResponse: …
├── Trace: Turn 2  (trace_id_2)
│   └── Turn 2: <prompt preview>
│       ├── tool: read_file
│       └── assistantResponse: …
└── …
```

### Why reconstruction is required

`MlflowClient.start_span(trace_id=..., parent_id=...)` does not work across hook processes because the parent lookup is process-local. The bridge therefore reconstructs the parent span locally using:

- `TraceInfo`
- `LiveSpan`
- `InMemoryTraceManager`
- a real OTel `_Span`
- `start_detached_span(parent=...)`

### Trace lifecycle

Each turn trace is kept open (IN_PROGRESS) while tool calls and assistant messages accumulate. The trace is ended either when the next `userPromptSubmit` arrives (starting a new turn) or when the `stop` event fires.

## 5. Maintenance Rules for Skills and Agents

When you touch tracing-aware evaluation code, preserve these rules:

1. Never rely on thread-local or in-memory parent stacks across process boundaries. Only serialized `tracing_context` is portable.
2. Stateless tools and isolated skills must accept `tracing_context` in their payload schema when they participate in the evaluation app.
3. Use `ensure_payload_has_tracing_context()` before reading tracing fields. Missing tracing context must degrade to `{}` instead of failing.
4. Use `inject_tracing_context()` when spawning the next traced hop.
5. Use `safe_start_subagent_span()` and `finish_started_span()` instead of open-coding child span creation in evaluation skills or tool registry code.
6. Reuse an existing in-process parent span when it already exists in `InMemoryTraceManager`; do not blindly reconstruct and overwrite it.
7. Keep tracing optional. Normal agent or skill logic must still succeed when MLflow tracing is disabled.
8. Do not move evaluation-only tracing helpers back into repo-root application packages. Keep them under `evaluations/` unless they become real product code.

## 6. Hook and Payload Conventions

Important hook payload keys are snake_case:

| Key | Meaning |
|---|---|
| `session_id` | Copilot session identifier |
| `tool_name` | Tool name in `preToolUse` |
| `tool_input` | Tool payload |
| `prompt` | User prompt text |
| `model` | Model name |
| `source` | Session source |

Span naming conventions:

| Event | Span name | Span type |
|---|---|---|
| `userPromptSubmit` (root) | `Turn N: <prompt preview>` | `AGENT` |
| `preToolUse` | `tool: <tool_name>` | `TOOL` |
| assistant message | `assistantResponse: <preview>` | `CHAT_MODEL` |

## 7. How to Enable Tracing for Testing

Hook-based tracing is enabled by activating the hook file itself.

Manual equivalent:

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
Rename-Item (Join-Path $copilotRoot 'hooks/mlflow-tracker.json.disabled') 'mlflow-tracker.json'
```

Disable manually with:

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
Rename-Item (Join-Path $copilotRoot 'hooks/mlflow-tracker.json') 'mlflow-tracker.json.disabled'
```

When the active `hooks/mlflow-tracker.json` file is absent, the bridge is never invoked and the agent session proceeds without telemetry.

## 8. Diagnosis Workflow When Traces Break

Use this order so you separate environment issues from code issues quickly.

### 8.1 Confirm the MLflow server is active

Run at least one of these checks first:

```powershell
Test-NetConnection 127.0.0.1 -Port 5000
```

```powershell
(Invoke-WebRequest -Uri 'http://127.0.0.1:5000/' -UseBasicParsing).StatusCode
```

Expected result: the port check succeeds and the HTTP check returns a real status such as `200` or `302`.

If the server is not active, start it from the evaluation folder:

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
Push-Location (Join-Path $copilotRoot 'evaluations')
mlflow server --host 127.0.0.1 --port 5000
Pop-Location
```

### 8.2 Confirm tracing is actually enabled

Check that `hooks/mlflow-tracker.json` exists. If only `hooks/mlflow-tracker.json.disabled` exists, tracing is disabled by convention and no hook events will fire.

### 8.3 Confirm the Python environment can import the evaluation app

Use the preferred venv if present, otherwise the temporary fallback path:

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
$python = Join-Path $copilotRoot 'evaluations/.env/Scripts/python.exe'
if (-not (Test-Path $python)) { $python = 'python' }
& $python -m py_compile \
  (Join-Path $copilotRoot 'hooks/scripts/agent_config.py') \
  (Join-Path $copilotRoot 'hooks/scripts/mlflow_bridge.py') \
  (Join-Path $copilotRoot 'evaluations/main.py') \
  (Join-Path $copilotRoot 'evaluations/tracing_app/config/mlflow_config.py') \
  (Join-Path $copilotRoot 'evaluations/tracing_app/telemetry/context_manager.py') \
  (Join-Path $copilotRoot 'evaluations/tracing_app/orchestrator/tool_registry.py') \
  (Join-Path $copilotRoot 'evaluations/tracing_app/skills/base_skill.py') \
  (Join-Path $copilotRoot 'evaluations/tracing_app/skills/code_generator.py')
```

### 8.4 Replay a hook session manually

This verifies pending-to-bound session behavior without a live Copilot chat:

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
$python = Join-Path $copilotRoot 'evaluations/.env/Scripts/python.exe'
if (-not (Test-Path $python)) { $python = 'python' }
Remove-Item Env:COPILOT_AGENT_NAME -ErrorAction SilentlyContinue
'{"session_id":"trace-smoke-test","source":"new"}' |
  & $python (Join-Path $copilotRoot 'hooks/scripts/mlflow_bridge.py') --event sessionStart
$env:COPILOT_AGENT_NAME = 'Development'
'{"session_id":"trace-smoke-test","source":"new"}' |
  & $python (Join-Path $copilotRoot 'hooks/scripts/mlflow_bridge.py') --event sessionStart
```

Expected result:

- the first call writes a pending state with `trace_id: null`
- the second call binds the session to a real trace and experiment for the explicit agent

### 8.5 Run the local evaluation harness

```powershell
$copilotRoot = Join-Path $HOME '.copilot'
$python = Join-Path $copilotRoot 'evaluations/.env/Scripts/python.exe'
if (-not (Test-Path $python)) { $python = 'python' }
& $python (Join-Path $copilotRoot 'evaluations/main.py')
```

This checks the end-to-end explicit `tracing_context` contract through the local tool registry and example skill.

### 8.6 Inspect the local session state file

Look at `hooks/scripts/.mlflow_state_<session_id>.json`.

Key fields:

- `copilot_session_id`
- `agent_name`
- `experiment_id`
- `turn_count`
- `all_assistant_message_ids` — session-level set of emitted message IDs
- `current_turn.trace_id` — active turn trace
- `current_turn.span_id` — root span of active turn
- `current_turn.turn_number`

If `current_turn` is `null`, no turn is active (waiting for the next `userPromptSubmit`).

## 9. Common Failure Modes

| Symptom | Likely cause | Fix |
|---|---|---|
| No traces at all | MLflow server down or active hook file not enabled | Start the server and rename `mlflow-tracker.json.disabled` to `mlflow-tracker.json` |
| Session state exists but no turn trace | `userPromptSubmit` has not fired yet or previous turn was already finalised | Wait for the next `userPromptSubmit` hook event |
| `Parent span not found` | Child span code bypassed the reconstruction helpers | Use `reconstruct_parent_span()` or `safe_start_subagent_span()` |
| End warnings about not-started spans | Reconstructed root was started or re-registered incorrectly | Reuse existing parent span and avoid starting reconstructed parents in child flows |
| Wrong experiment name | Generic placeholder agent was used too early | Check pending-root flow and explicit `COPILOT_AGENT_NAME` propagation |

## 10. Practical Guidance for Future Changes

- If you change the evaluation package layout, update both hook scripts and this instruction file in the same change.
- If you add a new traced evaluation skill, add schema-level `tracing_context` support first, then wire the span lifecycle helpers.
- If you change hook behavior, always run both a compile check and at least one manual session replay.
- If tracing is not part of the task, leave it off and do not let it become a blocker for normal agent or skill development.
- Child spans remain the reliable record of prompt/tool activity even when the trace-level `response_preview` is only provisional.

## 5. Common Pitfalls

### Windows UTF-8 Encoding
MLflow prints emoji characters (🏃) during trace operations. On Windows with cp1252, this crashes with `UnicodeEncodeError`. **Always** wrap stdout/stderr at the top of any script before importing mlflow:

```python
import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")
```

### InMemoryTraceManager Singleton Reset
`InMemoryTraceManager.reset()` sets `_instance = None`. If you hold a reference to the old instance, it becomes stale. Always re-acquire via `get_instance()` after any reset. In normal hook usage this isn't an issue (each process starts fresh), but matters in tests.

### The `_traces` Cache Is Not a Plain Dict
`InMemoryTraceManager._traces` is a `cachetools.TTLCache`, not a `dict`. Entries can be evicted by TTL. The default TTL is controlled by `MLFLOW_TRACE_BUFFER_TTL_SECONDS`. For long sessions, check that this value is sufficient.

### Hook Command Format
In `mlflow-tracker.json`, use `"type": "command"` (not `"type": "bash"`). Shell variable expansion like `$COPILOT_AGENT_NAME` does **not** work on Windows — read environment variables inside the Python script via `os.environ`.

### `start_span` vs `start_detached_span`
- `MlflowClient.start_span()` — requires parent span in local `InMemoryTraceManager`. Use only when parent was created in the **same process**.
- `start_detached_span()` — takes an OTel span object directly as `parent`. Bypasses the manager lookup. Use this for cross-process child spans after reconstruction.
- Never pass `experiment_id` to `start_detached_span` for non-root spans. It triggers `span._span.attributes.pop(...)` on an `_Span` that doesn't have a `_span` attribute, causing `AttributeError`.

### `sessionEnd` Is Not Reliable Enough To Be Foundational
In VS Code chat contexts, `sessionEnd` may not fire on slash commands such as `/exit`, tab closure, or abandoned conversations. Design the bridge so traces remain inspectable without that event.

Use `sessionEnd` only for:

- a best-effort final summary child span,
- opportunistic local cleanup.

Do **not** use it as the only moment when the root becomes visible.

### Trace-Level Previews Can Be Stale By Design
Because the root is exported immediately for live visibility, `request_preview` is useful and stable, but `response_preview` may continue to reflect the root's initial placeholder output even after later summary spans are added.

When you need the authoritative end-of-session outcome, inspect the child summary span (`session: sessionEnd` or `session: staleCleanup`) instead of trusting only `response_preview`.

### State Files Are Operational, Not Historical
`.mlflow_state_<session_id>.json` exists only to let later hook processes reconstruct the parent span and to let cleanup summarize abandoned sessions. It is not an audit log and should not be treated as canonical history.

If you need to debug what happened:

1. Query the MLflow trace by `trace_id`.
2. Inspect root span existence, child spans, and summary spans.
3. If the session is still active, inspect the current state file for that `session_id`.
4. If the state file is gone and no summary child exists, the session likely ended before cleanup or was manually removed.

### Debugging Checklist For Future Failures
When a user reports "the root is missing" or "events are top-level":

1. Look up the trace by `trace_id` and check `state`, `request_preview`, `response_preview`, and span count.
2. Confirm whether a root span exists.
3. Inspect child span `parent_id` values; if they all point to the same missing span ID, reconstruction data existed but no visible root was exported.
4. Check for a matching `.mlflow_state_<session_id>.json` file.
5. Determine whether the session is still active, explicitly ended (`session: sessionEnd`), or only cleaned up later (`session: staleCleanup`).
6. Verify payload keys are snake_case: `session_id`, `tool_name`, `tool_input`.
7. Verify child spans have the correct `SpanType` and `copilot.*` attributes.
8. Remember that a provisional root output of `{"status": "active", "summary": "session_started"}` is expected in live sessions.

### OTel Span ID Format
MLflow `span_id` is a **16-character hex string** (zero-padded). To convert an OTel integer span ID: `format(otel_int, "016x")`. The MLflow `trace_id` is `"tr-" + 32-char hex`. These conversions must be exact for lookups to succeed.

### Attribute Encoding
OTel span attributes consumed by MLflow helpers (like `get_otel_attribute`) expect values to be **JSON-encoded strings**, not raw values. Always use `json.dumps(value)` when setting attributes like `SpanAttributeKey.REQUEST_ID`.

## 6. Verified Against

- **MLflow**: 3.8.1
- **OpenTelemetry SDK**: (bundled with MLflow)
- **Python**: 3.10
- **OS**: Windows 11

If MLflow upgrades change `InMemoryTraceManager`, `start_detached_span`, or the span processor pipeline, the reconstruction logic may need updating. The key internal types to monitor are:
- `mlflow.tracing.trace_manager.InMemoryTraceManager` (register_trace, register_span, get_span_from_id)
- `mlflow.tracing.provider.start_detached_span`
- `mlflow.tracing.processor.base_mlflow.BaseMlflowSpanProcessor` (on_start, on_end, _update_trace_info)
- `mlflow.entities.span.LiveSpan`
