---
name: session-retrospective
description: >
  Review the current session for errors, failed commands, workarounds, and new
  learnings. Propose targeted additions to the project's knowledge base docs —
  then write them after explicit user confirmation. Use at the close of any
  session that involved API calls, script execution, MCP tool use, or debugging.
  Trigger phrases: session retrospective, log what we learned, update the docs,
  what broke, end of session, close out session.
argument-hint: 'Optional: name a specific doc to focus on (e.g. "SITECORE_SCRIPTING_CONVENTIONS.md"), or leave blank to review the full session.'
---

# Session Retrospective

## Purpose

Capture what worked, what broke, and what had to be worked around — and make
sure that knowledge lands permanently in the project's context files so future
sessions don't repeat the same mistakes.

This skill is **confirm-before-write**: it analyses the session, proposes
additions as a table, and only writes to files after you approve.

---

## When to Run

- At the close of any session involving script execution, terminal commands, or
  API/MCP calls
- After debugging a recurring issue that wasn't documented yet
- After discovering a new API behavior, field name rule, or tool limitation
- After a build script run that required mid-session corrections
- Any time you hear yourself say "I need to remember this"

---

## Step 1 — Review the Session

Scan the conversation history and terminal output for:

### Signals to look for

| Signal | Examples |
|--------|----------|
| **Failed commands** | Exit code ≠ 0, `NativeCommandError`, `not recognized`, `permission denied` |
| **API / GQL warnings** | `WARNING: GQL: Cannot find a field`, `404 Not Found`, `fetch failed`, `fs.readFile is not implemented` |
| **Workarounds applied** | "Instead of X, I used Y because…" |
| **Corrected assumptions** | Wrong field name used first, then corrected; wrong GUID format; wrong parameter name |
| **Retry patterns** | Same command run 2+ times with changes before it succeeded |
| **New confirmations** | A behavior or field name confirmed working for the first time |
| **Env / auth patterns** | Token expiry behaviour, clone auth issues, CLI session vs bearer token differences |
| **Tool limitations discovered** | An MCP tool, CLI command, or API endpoint that doesn't work as expected |

### What NOT to capture

- Things already documented in the project's context files (skip duplicates — check first)
- One-off typos or copy-paste mistakes with no generalizable lesson
- Things that only apply to a single run and won't recur

### Also scan for: README Gaps

Read `.github/infuse/README.md` and check whether the session surfaced anything that makes it out of date or incomplete:

| Signal | Examples |
|--------|----------|
| **Missing parameter / option** | A rendering parameter or CLI flag used this session that isn't listed in the README |
| **Undocumented workflow step** | A step the team reliably performs that has no coverage in the workflow section |
| **Stale content** | A claim, table value, or path that no longer matches actual practice |
| **Missing distinction / caveat** | An important "don't do X" or "this is Infuse-only" note that would prevent misuse |
| **Missing troubleshooting row** | An error or symptom encountered this session not already in the Troubleshooting table |

Only flag items that would help a **new team member reading the README cold** — skip minor wording improvements.

---

### Also scan for: Repeated Tasks (Skill Candidates)

Look for sequences of steps that were performed manually and are likely to recur:

| Signal | Examples |
|--------|----------|
| **Multi-step ritual** | Same sequence of 3+ commands run at the start or end of every session |
| **Scripted workaround** | A PowerShell/bash script written mid-session to automate something tedious |
| **Lookup-then-act pattern** | Fetching an ID/token/path before every operation of the same type |
| **Repeated tool chain** | Same MCP calls made in the same order more than once |
| **"I always have to..."** | Any phrase like "as usual", "like we did last time", "same as before" |

### Also scan for: Optimization Opportunities

Look for places where the workflow was slower or riskier than it needed to be:

| Signal | Examples |
|--------|----------|
| **Trial-and-error sizing** | Multiple iterations tweaking a value before landing on the right one |
| **Missing guard / dry-run** | A destructive or slow operation ran without a preview step |
| **Auth friction** | Token expired mid-task; had to re-run `dotnet sitecore cloud login` |
| **Manual step that could be automated** | Copy-pasting an ID from one output to the next command |
| **Context loss between sessions** | Work had to be reconstructed from memory or memory files at session start |

---

## Step 2 — Build the Proposal Table

For each candidate learning, produce a row:

```
| # | Learning | Category | Recommended doc | Section | Action |
|---|----------|----------|-----------------|---------|--------|
| 1 | `git push` exits with code 1 even on success when stderr contains remote tracking info | Dev tooling | (project CONTEXT.md or a new agent-patterns.md) | Agent Terminal Patterns | Add note |
| 2 | `gh repo clone` uses SSH by default; must set GH_PROTOCOL=https or use `gh auth setup-git` first | Dev tooling | (new or existing) | Git / GitHub Patterns | Add note |
| 3 | ... | | | | |
```

**Category values:** `API behavior`, `Field names`, `Tool limitation`, `Auth / tokens`, `CLI behavior`, `Dev tooling`, `Content rules`, `Layout / DPID`, `Media upload`, `Agent process`

**Action values:** `Add note`, `Add example`, `Correct existing entry`, `Create new section`, `Create new doc`

**Recommended doc** — choose the most appropriate existing doc first:
- Scripting / API / GraphQL patterns → `SITECORE_SCRIPTING_CONVENTIONS.md`
- MCP tool behavior, what works/doesn't → `MARKETER_MCP_KNOWLEDGE_BASE.md`
- Project decisions, milestones, open questions → `CONTEXT.md` (Key Decisions table)
- Component specs, field names, rendering IDs → `VXA_COMPONENT_SPECS.md`
- General dev tooling, git, terminal patterns → create `.solution/docs/DEV_PATTERNS.md` if it doesn't exist
- Cross-project / agent-level patterns → create `.solution/docs/AGENT_PATTERNS.md` if it doesn't exist

If the right doc doesn't exist yet, note that in the Action column.

---

## Step 2b — README Proposals

For each README gap found in Step 1, produce a row:

```
| # | Gap | Section | Change |
|---|-----|---------|--------|
| 1 | `styles` param not listed in Tier 3 table | Step 5 parameter table | Add row with description and Infuse-only caveat |
| 2 | ... | | |
```

**Change values:** `Add row`, `Add section`, `Update existing`, `Remove stale content`, `Add caveat`

This table is proposals only — do not edit the README yet.

---

## Step 2c — Forward-Looking Recommendations

Using the "Repeated Tasks" and "Optimization Opportunities" signals from Step 1, build a second table:

```
| # | Observation | Type | Recommendation | Effort |
|---|-------------|------|---------------|--------|
| 1 | Variant creation requires 5 manual steps each time | Repeated task | Codify into `add-sitecore-variant` skill or a reusable PS script | Low |
| 2 | Auth token expires mid-session with no warning | Optimization | Add token-expiry check at the top of every API script | Low |
| 3 | ... | | | |
```

**Type values:** `Repeated task`, `Optimization`, `Missing guard`, `Auth friction`, `Context loss`

**Effort values:** `Low` (< 30 min), `Medium` (30 min – 2 h), `High` (> 2 h)

This table is proposals only — do not create skills or scripts yet. The user decides which (if any) to act on.

---

## Step 3 — Present and STOP

Post **all three tables** to the user:
1. **Knowledge-base proposals** (Step 2) — doc entries to write
2. **README proposals** (Step 2b) — README gaps to close
3. **Forward-looking recommendations** (Step 2c) — skills/optimizations to consider

Also state which docs / files would be modified or created across tables 1 and 2 combined.
Any items you are uncertain about, flag separately — do not include in the write batch without confirmation.

**Do not write anything yet.**

Then stop and wait for the user to:
- Approve all → proceed to Step 4 (for doc writes) and note any skill/optimization items for a follow-up task
- Approve some → restate the approved subset, proceed
- Edit wording → incorporate edits, proceed
- Reject → skip and close

---

## Step 4 — Write Approved Items

For each approved item:

1. **If the target doc exists:** append to the appropriate section, or add a new
   subsection if needed. Do not reformat unrelated content.

2. **If the target doc does not exist:** create it with a minimal header and the
   new content block. Announce that you created a new file.

3. **Key Decisions table entries** (for `CONTEXT.md`): follow the existing table
   format exactly:
   ```
   | {today's date} | {one-line decision or finding} | {short notes} |
   ```

4. **Scripting conventions entries**: follow the existing H2/H3 structure. Add
   under the most relevant existing section, or add a new H2 if truly a new
   category.

5. **After writing each file:** briefly confirm what was added (file name +
   section heading). Do not summarize the content — just confirm it landed.

---

## Step 4b — Sync Design-System State (if applicable)

If `.solution/design-system-state.json` exists AND any design-system phase surfaced a learning, gap, or workaround during this session (preflight, tokens, fonts, textUtility, baseComponents, componentRules), log one structured issue per learning via the CLI.

For each learning, run:

```bash
vxa design-system:state issue add \
  --phase <phase> \
  --severity <info|warn|error> \
  --category <slug>          # e.g. cli-gap, missing-var, token-mismatch, parity, hallucination
  --ref <token-or-component> # optional — the symbol the issue is about
  --message "<short description>" \
  --resolution "<what this run did about it>" \
  --suggested-action "<what a human should do next>" \
  --source session-retrospective \
  --dedupe
```

`--dedupe` skips entries with the same `phase + ref + category` already in the log so re-running the retrospective is safe.

Skip silently when:
- `.solution/design-system-state.json` does not exist, or
- No design-system phase status changed in this session, or
- The session produced no new learnings worth attaching to a phase.

---

## Step 5 — Project Sync (if applicable)

If this skill is being run in a solution project that has a copy of this skill
under `.github/skills/`, and the canonical copy in `skills/` was not modified —
no sync needed.

If the project's `.github/skills/session-retrospective/SKILL.md` is a copy from
a prior version, note that a newer version exists in `skills/` and offer to sync.

---

## Step 6 — Close Out

Summarize:
- N items written to M files
- Any items skipped and why
- Reminder: commit the updated doc files to git before ending the session

---

## Notes for the Agent

- **Never write without confirmation.** This skill analyses and proposes; the user approves.
- **Check before writing.** Before adding an item, do a quick grep/search to confirm it isn't already in the target doc. Duplicates erode trust in the docs.
- **Be specific.** "Don't use X" is less useful than "Using X causes Y — use Z instead because..."
- **Date entries.** All Key Decisions table rows should be dated with today's date.
- **Don't over-capture.** 3 high-quality entries per session beats 15 vague ones. Prefer specificity over volume.
- **Hallucination guard.** If you are unsure whether something you observed is a real pattern or a one-time fluke, flag it as `(unconfirmed — 1 occurrence)` in the proposal table. Do not present it as established fact.
