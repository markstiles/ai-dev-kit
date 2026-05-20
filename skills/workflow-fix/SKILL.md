---
name: workflow-fix
description: 'Apply patches proposed by the @Diagnostics agent. Use when: you have a diagnostic report and want to apply its Critical/High fixes, or when the user says "apply the diagnostic fixes", "apply the workflow patches", "fix the issues from the audit", "patch the workflow". Confirm-before-write — never applies patches without explicit per-finding approval.'
argument-hint: 'Optional: path to a diagnostic report file, or paste the report inline'
---

# Workflow Fix

## Purpose

Companion to the [Diagnostics](../../agents/diagnostics.agent.md) agent. The diagnostician produces a read-only report with patch diffs. This skill applies those patches to workflow files (`.agent.md`, `SKILL.md`, `*.instructions.md`, `copilot-instructions.md`, `project-config.json`, `developer-config.json`) — but only after the user confirms each one.

The diagnostician analyses; this skill executes. The split keeps diagnosis read-only and writes auditable.

---

## When to Use

- Immediately after running `@Diagnostics`, when the report contains "Suggested Patch Diffs"
- When the user pastes a diagnostician report and asks to apply some/all of it
- When acting on a `regression-snapshot` diff that surfaces a new Critical finding

## When NOT to Use

- For general code edits — use the default agent
- To edit non-workflow files (anything outside `agents/`, `skills/`, `instructions/`, or `copilot-instructions.md`)
- Without a diagnostic report — patches must originate from the diagnostician, not be invented here

---

## Inputs

The skill needs a list of findings with patch diffs. Accept any of:

1. **Inline paste** — user pastes the diagnostician's "Suggested Patch Diffs" block.
2. **File path** — user provides a path to a saved report (e.g. from `workflow-snapshot`).
3. **Most-recent** — if neither is provided and a `tmp/workflow-diag-*.md` exists, offer the newest one.

If no report is available, stop and tell the user to run `@Diagnostics` first.

---

## Procedure

### Step 1 — Parse findings

Extract every patch from the report. For each, capture:

- Severity (Critical / High / Medium / Low)
- Dimension (Reachability / Contract / State / Cost / etc.)
- Target file path
- The diff or replacement block
- The one-line rationale from the report

Build a numbered table:

```
| # | Severity | File | Change | Rationale |
|---|----------|------|--------|-----------|
| 1 | Critical | agents/preflight.agent.md | Add Check 6 | developer-config never created |
| 2 | High     | skills/init-design-system/SKILL.md | Add CC short-circuit note | Phase 1.8 wastes calls |
```

### Step 2 — Pre-flight each patch

Before presenting, validate every patch:

- **File exists?** If not, mark `(target missing — needs `create` not `edit`)`.
- **Old text exists exactly once?** Use `grep_search` with the diff's pre-image. If 0 or >1 matches, flag `(context drift — apply manually)`.
- **Outside workflow scope?** If the patch targets a file outside `agents/`, `skills/`, `instructions/`, or `copilot-instructions.md`, refuse and surface in a "Skipped" list.

Findings that fail pre-flight do not get applied — only flagged.

### Step 3 — Present and STOP

Show the user:

1. The full numbered table from Step 1
2. A "Pre-flight" column with `OK` / `BLOCKED` per row
3. A summary: `N applicable, M blocked, P out of scope`

Then ask one question:

> Which patches should I apply?
> - **All applicable** (recommended for Critical only)
> - **Critical + High**
> - **Specific rows**: list the numbers (e.g. `1, 3, 7`)
> - **None — abort**

**Do not apply anything yet.**

### Step 4 — Apply approved patches

For each approved row:

1. Re-read the target file (drift check — fail fast if it changed since pre-flight).
2. Apply the patch using `replace_string_in_file` or `multi_replace_string_in_file`.
3. Run `get_errors` on the file for syntax validation.
4. Record result: `APPLIED` / `FAILED` / `SKIPPED`.

Apply patches in dependency order when possible:
- Frontmatter fixes before body edits to the same file
- Schema/contract fixes before the agents that consume them
- Reachability fixes (adding a missing handoff) before any patch that depends on the new path

If two patches target the same file, batch them via `multi_replace_string_in_file` to avoid intermediate save churn.

### Step 5 — Report

Emit a final table:

```
| # | File | Result | Notes |
|---|------|--------|-------|
| 1 | agents/preflight.agent.md | APPLIED | 2 hunks |
| 2 | skills/init-design-system/SKILL.md | APPLIED | 1 hunk |
| 3 | agents/setup.agent.md | FAILED | context drift — old block already changed |
```

Plus a one-paragraph summary:

> Applied N of M patches across K files. Suggest committing now: `git add .github && git commit -m "workflow: apply diagnostic patches"`. Re-run `@Diagnostics` to confirm the findings cleared.

---

## Constraints

- **Confirm-before-write** — never apply a patch without explicit per-finding approval (Step 3).
- **Workflow scope only** — refuse patches outside `agents/`, `skills/`, `instructions/`, and `copilot-instructions.md` (no source code, no `package.json`, no env files).
- **No invention** — never modify a patch's content. If the diff is wrong, refuse it and surface the issue.
- **No cascading edits** — if applying patch N reveals a new issue, do not auto-fix it. Note it for the next diagnostic run.
- **Atomic per-file** — when batching multiple patches per file, all-or-nothing: if any sub-patch fails, revert all hunks for that file.

---

## Notes for the Agent

- Always run `get_errors` after each file edit. Frontmatter typos and broken markdown will silently disable the customization.
- Prefer reusing the diagnostician's exact patch text. If you must reformat (e.g. to match `replace_string_in_file`'s 3-line context rule), do so deterministically — do not "improve" the change.
- If the user says "apply all" without specifying severity, default to **Critical only** and ask before going further.
- When done, suggest the user re-run `@Diagnostics` to verify the report is now clean.
