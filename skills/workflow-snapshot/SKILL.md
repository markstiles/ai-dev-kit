---
name: workflow-snapshot
description: 'Capture and compare workflow health snapshots over time. Use when: you want to track how the agent + skill workflow health changes between sessions or commits, run "workflow regression check", "compare workflow health", "snapshot the workflow", "diff workflow runs", or detect when a recent change made the pipeline slower / introduced a new dead path. Pairs with @Diagnostics (snapshot saver) and workflow-fix (post-fix verification).'
argument-hint: 'Subcommand: capture | diff [old] [new] | list | latest'
---

# Workflow Snapshot

## Purpose

Stores periodic snapshots of the workflow's static health (output of `@Diagnostics`) plus a small set of structural metrics, then diffs them on demand. This is a lightweight "git blame for workflow health" — answer questions like:

- *"Did this PR introduce a new orphan skill?"*
- *"How has the Critical-finding count changed since last week?"*
- *"Which agents grew the most tool calls in the last 30 days?"*

This skill does **not** profile runtime — it operates purely on what `@Diagnostics` can statically see.

---

## When to Use

- After every meaningful change to `.github/agents/`, `.github/skills/`, or `.github/instructions/`
- Before merging a PR that touches workflow files
- When investigating a regression (e.g. "this used to work" — diff against the snapshot from when it did)
- As a scheduled check (the user can wire it into a CI job using the `capture` subcommand)

## When NOT to Use

- For source code regression analysis — use git
- For runtime performance — this skill has no execution data

---

## Storage

Snapshots are written to `.workflow-snapshots/` at the repo root. Each snapshot is a folder named with an ISO timestamp:

```
.workflow-snapshots/
├── 2026-04-30T14-22-00/
│   ├── report.md           # Full @Diagnostics output
│   ├── metrics.json        # Machine-readable summary (counts, ranks, totals)
│   └── inventory.json      # All workflow files + checksums + line counts
├── 2026-05-01T09-00-00/
│   └── ...
└── latest -> 2026-05-01T09-00-00   # Symlink to newest snapshot
```

Add `.workflow-snapshots/` to `.gitignore` — these are local only. The skill will offer to do this on first use if the entry is missing.

---

## Subcommands

### `capture`

1. Invoke `@Diagnostics` with "full audit". Save its full report to `report.md`.
2. Parse the report and extract counts per dimension into `metrics.json`:

   ```json
   {
     "capturedAt": "2026-04-30T14:22:00Z",
     "gitSha": "abc1234",
     "files": { "agents": 7, "skills": 14, "instructions": 30 },
     "findings": {
       "critical": 0, "high": 2, "medium": 5, "low": 8
     },
     "byDimension": {
       "reachability": 1, "contract": 0, "state": 2, "cost": 4,
       "parallelization": 0, "lineage": 0, "failure": 1, "quality": 5,
       "drift": 1, "security": 1
     },
     "topIssues": [
       { "severity": "high", "dimension": "cost", "summary": "redundant Atlassian probe in @Setup and @Preflight", "file": ".github/agents/setup.agent.md:602" }
     ]
   }
   ```

3. Build `inventory.json` — for every workflow file, record path, SHA-256 (use `shasum -a 256`), and line count.
4. Update the `latest` symlink: `ln -sfn <new-folder> .workflow-snapshots/latest`
5. Print: `Snapshot saved to .workflow-snapshots/{timestamp} — {N} findings ({critical} critical, {high} high)`

### `diff [old] [new]`

Defaults: `old = previous snapshot`, `new = latest`. Accept either an ISO timestamp or a relative ref (`-1`, `-2` for N-back).

For each axis, produce a delta:

```
# Workflow Snapshot Diff
**From:** 2026-04-30T14-22-00  →  **To:** 2026-05-01T09-00-00
**Git:** abc1234 → def5678 (12 commits)

## Findings Delta
| Severity | Before | After | Δ |
|---|---|---|---|
| Critical | 0 | 1 | +1 ⚠ |
| High     | 2 | 1 | -1 ✓ |
| Medium   | 5 | 6 | +1 |
| Low      | 8 | 8 |  0 |

## New issues (regressions)
| Severity | Dimension | Finding | File |
|---|---|---|---|
| Critical | Reachability | @Workflow Fix orphaned — no agent invokes it | .github/skills/workflow-fix/SKILL.md |

## Resolved issues
| Severity | Dimension | Finding |
|---|---|---|
| High | Cost | Redundant Atlassian probe in @Setup |

## File-level changes
| File | Lines Δ | SHA Δ |
|---|---|---|
| .github/agents/preflight.agent.md | +84 | abc → 9f1 |
| .github/skills/figma-extract-tokens/SKILL.md | +3 | def → 712 |
```

If a regression of severity Critical appears, end with:

> **Recommendation:** run `@Diagnostics` to inspect, then `/workflow-fix` to apply the suggested patch.

### `list`

Print every snapshot folder, its capture date, git SHA, and finding totals — one row per snapshot, newest first. Limit to the most recent 20.

### `latest`

Print the most recent snapshot's `metrics.json` summary as a one-screen scoreboard:

```
Workflow Health — captured 2026-05-01 09:00:00Z (def5678)

Findings:        1 critical · 1 high · 6 medium · 8 low
Top dimension:   cost (4)
Files tracked:   7 agents · 14 skills · 30 instructions
Largest agent:   .github/agents/development.agent.md (412 lines)
Most-referenced skill: jira-ticket-developer (8 callers)
```

---

## Procedure

1. **Determine subcommand.** Use the `argument-hint`. If the user just says "snapshot", default to `capture`. If they say "compare" / "diff" without args, default to `diff -1 latest`.

2. **Verify storage.** If `.workflow-snapshots/` does not exist, create it. If `.gitignore` does not contain `.workflow-snapshots/`, ask the user before adding it (one-line edit).

3. **Run the subcommand.** For `capture` and `diff`, the bulk of the work is delegated to `@Diagnostics` — this skill only orchestrates: invoke, parse, persist, render.

4. **Output.** Always print a copy of the rendered table/scoreboard to chat. Do not silently file-and-forget.

5. **Cleanup policy.** When snapshot count exceeds 50, prune the oldest 10. Ask before deleting.

---

## Constraints

- **Read-only on workflow files.** This skill writes only to `.workflow-snapshots/` and (with confirmation) `.gitignore`.
- **No silent invocation of fixes.** The skill reports regressions; applying patches goes through `/workflow-fix` after explicit user direction.
- **Deterministic naming.** ISO-8601 timestamps with colons replaced by hyphens (filesystem safe). Always UTC.
- **No git commits.** The skill never runs `git add` / `git commit`. Surface the suggested commit command in the output instead.
- **Small inventory.** Track only files inside `.github/agents/`, `.github/skills/`, `.github/instructions/`, plus `copilot-instructions.md` and `AGENTS.md` if present. Don't snapshot the whole repo.

---

## CI Hook (optional)

The `capture` subcommand is suitable for CI. Example workflow step:

```yaml
- name: Capture workflow health snapshot
  run: |
    # invoke the skill non-interactively (e.g. via `gh copilot` or your agent runner)
    # then upload .workflow-snapshots/latest as an artifact
```

If a `diff` between the PR head and the base branch's snapshot reveals any new Critical finding, fail the build. Surface the recommendation block from the diff output as the failure message.

---

## Notes for the Agent

- Use `git rev-parse --short HEAD` to capture `gitSha`. If the working tree is dirty, append `-dirty`.
- `shasum -a 256 <file> | awk '{print $1}'` produces the digest. On Linux, fall back to `sha256sum`.
- Symlink updates must use `ln -sfn` (force, no-deref) so they overwrite cleanly.
- When parsing the diagnostician's report, treat the "Top 5" table as authoritative for `topIssues` — don't try to re-rank.
- If the diagnostician returns no findings, still write a snapshot — a clean snapshot is the most valuable kind because it forms the baseline for future regressions.
