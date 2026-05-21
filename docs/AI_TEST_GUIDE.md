# Agent Test Guide

Manual test scripts for verifying each agent and its distinct execution paths. Walk through each test to confirm the agent behaves as documented.

## Prerequisites

- Workspace: `velir-xmcloud-accelerator` cloned and dependencies installed
- MCP servers configured in `.vscode/mcp.json` (Jira + Figma)
- A Jira project with feature tickets (e.g., `DRXMC`)
- A Figma file with design variables
- Sitecore Authoring CLI configured (`packages/cli/.env`)

---

## 🔍 1. Project Management

**Agent file**: `.github/agents/project-configuration.agent.md`

### 1.1 Full Project Management

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Project Management` | Agent asks for a Jira project key |
| 2 | Provide project key (e.g., `DRXMC`) | Agent queries Jira for all feature tickets |
| 3 | Wait for classification | Each ticket classified as `component`, `page`, `enumeration`, or `other` |
| 4 | Wait for data extraction | Fields, variants, containers, dependencies extracted per ticket |
| 5 | Review shared fields | Agent identifies fields appearing in multiple tickets with recommendations |
| 6 | Review dependency graph | Agent builds dependency graph and assigns build phases (1-4) |
| 7 | Review Figma tokens | If Figma URLs found, agent extracts design variables |
| 8 | Review gaps | Tickets classified as `other` are listed with gap reasons |
| 9 | Check output file | `.solution/projects/{PROJECT-KEY}.json` created, conforms to schema |
| 10 | Check summary | Agent presents formatted summary with counts, build order, gaps |

✅ **Pass criteria**: JSON file written, all tickets accounted for, no silent skips.

### 1.2 Filtered analysis (epic/label scoped)

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Project Management` with a filter (e.g., "only epic X" or "label = MVP") | Agent applies filter to JQL query |
| 2 | Wait for results | Only matching tickets analyzed |
| 3 | Check output | JSON contains only filtered tickets |

✅ **Pass criteria**: Non-matching tickets excluded from output.

### 1.3 Analysis with Figma URL provided

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Project Management`, provide project key + Figma URL | Agent uses Figma URL for global token extraction |
| 2 | Check `figma` section in output JSON | Design tokens (colors, typography, spacing) recorded |

✅ **Pass criteria**: `figma` section populated in output JSON.

### 1.4 Re-analysis (overwrite existing)

| Step | Action | Expected |
|------|--------|----------|
| 1 | Run analysis on a project that already has `.solution/projects/{KEY}.json` | Agent replaces the file with a fresh snapshot |
| 2 | Check file | New analysis reflects current Jira state |

✅ **Pass criteria**: File overwritten, `buildStatus` fields reset to `not-started`.

---

## 🏗️ 2. Development

**Agent file**: `.github/agents/development.agent.md`

### 2.0 Startup — scope selection

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Development` | Agent asks what scope: single ticket, multiple tickets, or Project Management |
| 2 | Select a scope by number or describe task in natural language | Agent maps to the correct scope |
| 3 | Observe preflight | ALL checks run unconditionally (Jira active, Figma/Confluence config present) |

✅ **Pass criteria**: Scope correctly identified, full preflight runs.

### 2.0.1 Preflight — all checks pass

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start with all services configured | All 5 checks run |
| 2 | Review output table | Jira shows PASS (active), Figma/Confluence show PRESENT (config exists), others PASS |

✅ **Pass criteria**: Preflight table shown, required checks PASS, config checks PRESENT.

### 2.0.2 Preflight — check failure and recovery

| Step | Action | Expected |
|------|--------|----------|
| 1 | Remove `packages/cli/.env` temporarily | Check 1 (Sitecore CLI) fails |
| 2 | Agent reports the failure | Clear error message with proposed fix |
| 3 | Restore `.env`, tell agent to re-check | Only the failed check re-runs, passes |
| 4 | Development proceeds | Agent continues to scope workflow |

✅ **Pass criteria**: Failed check diagnosed, only failed check re-run, recovery works.

### 2.0.3 Preflight — Jira connection required

| Step | Action | Expected |
|------|--------|----------|
| 1 | Disconnect Jira MCP server | Check 3 (MCP: Jira active) fails |
| 2 | Agent blocks | Reports Jira is required and assists with reconnection |

✅ **Pass criteria**: Agent does not proceed without active Jira connection.

### 2.0.4 Preflight — Figma/Confluence config missing

| Step | Action | Expected |
|------|--------|----------|
| 1 | Remove Figma from `.vscode/mcp.json` | Check 3 (MCP: Figma config) shows MISSING |
| 2 | Agent warns but does not block | Notes it will be tested when a ticket requires it |

✅ **Pass criteria**: Missing config reported as warning, not a blocking failure.

---

### 2.1 Scope 1 — Single Ticket

#### 2.1.1 Component ticket

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide a component ticket key (e.g., `DRXMC-42`) | Agent dispatches to `jira-ticket-developer` skill |
| 2 | Classification | `jira-ticket-developer` classifies ticket as `component` |
| 3 | Variable extraction | Fields, variants, containers, dependencies, Figma URL extracted |
| 4 | Skill loading | `jira-ticket-developer` reads `xmc-component/SKILL.md` |
| 5 | Data model analysis | Mandatory data model analysis gate runs |
| 6 | Sitecore items created | Rendering, datasource template created via CLI |
| 7 | Serialization pull | `dotnet sitecore ser pull` runs successfully |
| 8 | Next.js files generated | Props, variant, mock, story, main component files created |
| 9 | TypeScript check | No new compile errors introduced |

✅ **Pass criteria**: Sitecore items serialized, Next.js component builds without errors.

#### 2.1.2 Component ticket with Figma URL

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide a component ticket that includes a Figma URL | `jira-ticket-developer` fetches ticket |
| 2 | Figma URL detected | `jira-ticket-developer` loads `figma-developer` skill |
| 3 | Deferred Figma test | Figma MCP connection tested now (not during preflight) |
| 4 | Design implemented | `figma-developer` runs `figma-implement-design` for visual code |
| 5 | Integration | Sitecore items + visually accurate Next.js component generated |

✅ **Pass criteria**: Sitecore items + Figma-accurate component generated. Figma tested on-demand.

#### 2.1.3 Component ticket with Figma — MCP not connected

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide a component ticket with Figma URL, Figma MCP not running | `jira-ticket-developer` detects Figma URL |
| 2 | Figma MCP test fails | Agent notifies user and assists with connecting Figma MCP |
| 3 | User connects Figma MCP | Agent re-tests and proceeds with Figma implementation |

✅ **Pass criteria**: Deferred test catches the issue, user assisted, work continues after fix.

#### 2.1.4 Page ticket

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide a page ticket key | `jira-ticket-developer` fetches ticket, classifies as `page` |
| 2 | Skill loading | `jira-ticket-developer` reads `xmc-page/SKILL.md` |
| 3 | Page template created | Template, placeholder settings, partial/page designs via CLI |
| 4 | Branch template | Branch template created if specified |
| 5 | Serialization pull | Runs successfully |

✅ **Pass criteria**: Page template and placeholder settings serialized.

#### 2.1.5 Enumeration ticket

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide an enumeration ticket key | `jira-ticket-developer` fetches ticket, classifies as `enumeration` |
| 2 | Skill loading | `jira-ticket-developer` reads `xmc-enumeration/SKILL.md` |
| 3 | Enum items created | Folder + value items created via CLI |
| 4 | Optional TypeScript enum | `.ts` enum file generated if applicable |
| 5 | Serialization pull | Runs successfully |

✅ **Pass criteria**: Enum folder, value items, and optional TS file created.

#### 2.1.6 Unclassifiable ticket

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide a ticket that doesn't match component/page/enumeration | `jira-ticket-developer` classifies as `other` |
| 2 | Gap handling | Agent informs user, lists what would be needed to support it |
| 3 | Offers options | "Proceed manually with guidance" or "Skip it" |

✅ **Pass criteria**: No crash, clear communication about the gap.

### 2.2 Scope 2 — Multiple Tickets

#### 2.2.1 Build plan and dependency ordering

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide 3 ticket keys (e.g., `DRXMC-10 DRXMC-20 DRXMC-30`) | Agent fetches all 3 |
| 2 | Dependency analysis | Agent traces mapping links between tickets |
| 3 | Build plan presented | Ordered table: enums first, then pages, then components |
| 4 | User confirms | Agent dispatches each to `jira-ticket-developer` in sequence |
| 5 | Progress tracking | Agent reports which tickets are done and which remain |

✅ **Pass criteria**: All tickets built in dependency order, progress tracked.

#### 2.2.2 Out-of-order dependency warning

| Step | Action | Expected |
|------|--------|----------|
| 1 | Select a component ticket before its enumeration dependency is built | Agent warns about dependency |
| 2 | Confirm override | Agent proceeds after user confirms |

✅ **Pass criteria**: Warning shown, override allowed, build completes.

---

### 2.3 Scope 3 — Project Management

#### 2.3.1 Load and summarize

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide path to analysis JSON (e.g., `.solution/projects/DRXMC.json`) | Agent reads the file |
| 2 | Summary presented | Build order table, progress counts, shared fields, gaps displayed |
| 3 | Agent suggests next action | Recommends following build order (enums → pages → components) |

✅ **Pass criteria**: Summary matches JSON content, build order is logical.

#### 2.3.2 Build a ticket from analysis

| Step | Action | Expected |
|------|--------|----------|
| 1 | Select a ticket from the summary | Agent reads ticket data from JSON |
| 2 | Dispatched to `jira-ticket-developer` | Correct skill loaded and run using pre-extracted data |
| 3 | JSON updated | `buildStatus` changes from `not-started` to `completed` |

✅ **Pass criteria**: Ticket built, JSON file updated.

#### 2.3.3 Resume progress across sessions

| Step | Action | Expected |
|------|--------|----------|
| 1 | Build 2 tickets in one session, end session | JSON shows 2 completed |
| 2 | Start new session, load same JSON | Summary shows correct progress counts |
| 3 | Agent suggests next unbuilt ticket | Follows build order from where you left off |

✅ **Pass criteria**: Progress persisted in JSON across sessions.

---

### 2.4 On-Demand — Theme Generation

#### 2.4.1 Full pipeline (no prior work)

| Step | Action | Expected |
|------|--------|----------|
| 1 | Mid-session, request theme generation and provide Figma URL | Agent loads `figma-developer` skill |
| 2 | Figma MCP tested on-demand | Connection verified before proceeding |
| 3 | Design tokens extracted | `figma-extract-tokens` writes theme CSS + instruction docs in one pass |

✅ **Pass criteria**: Full design system track runs end-to-end.

#### 2.4.2 Incremental sync

| Step | Action | Expected |
|------|--------|----------|
| 1 | Re-run with existing tokens | `figma-extract-tokens` runs in sync mode, diffs against Figma, updates only changed values |

✅ **Pass criteria**: Skips unchanged tokens, updates changed ones.

#### 2.4.3 Theme quality checks

| Step | Action | Expected |
|------|--------|----------|
| 1 | After theme generation | Agent runs quality checks |
| 2 | Verify OKLCH format | All colors in OKLCH, no hex/rgb/hsl |
| 3 | Verify `@theme inline` | Block present in `inline.css` |
| 4 | Verify selectors | Both `.brand-name` and `html:has(.brand-name)` |
| 5 | Verify dark mode | Dark files override colors only, not spacing/typography |
| 6 | Verify imports | `globals.css` imports all generated files |
| 7 | Verify `--vxa-` prefix | All CSS variables use `--vxa-*` naming |

✅ **Pass criteria**: All quality checks pass.

#### 2.4.4 Multi-brand theme

| Step | Action | Expected |
|------|--------|----------|
| 1 | Figma has multiple Variable Collection modes (Brand A, Brand B) | Agent generates per-brand files |
| 2 | Check files | `brand-a.css`, `brand-a-dark.css`, `brand-b.css`, `brand-b-dark.css` |
| 3 | Verify `inline.css` | Maps to `--vxa-*` variables (brand-agnostic) |

✅ **Pass criteria**: Each brand gets its own CSS file, shared inline mappings.

---

### 2.5 On-Demand — Accessibility Audit

#### 2.5.1 Component source code review

| Step | Action | Expected |
|------|--------|----------|
| 1 | Mid-session, request accessibility audit on a specific component | Agent loads accessibility instruction file + VXA references |
| 2 | Agent reviews source code | Checks all blocking items (alt text, accessible names, heading hierarchy, color, labels, focus, keyboard) |
| 3 | Findings presented | Table with blocking issues, warnings, and passes |
| 4 | Fix offered | Agent offers to fix blocking issues immediately |

✅ **Pass criteria**: Audit table produced, blocking issues actionable.

#### 2.5.2 Page review with automated tools

| Step | Action | Expected |
|------|--------|----------|
| 1 | Point agent to a running page (e.g., `http://localhost:3000/page`) | Agent runs axe and/or pa11y |
| 2 | Results parsed | Automated findings mapped to WCAG success criteria |
| 3 | Combined with manual checks | Agent adds manual findings to automated results |

✅ **Pass criteria**: Both automated and manual findings in one report.

#### 2.5.3 PR / changed files review

| Step | Action | Expected |
|------|--------|----------|
| 1 | Ask agent to review changed files for a11y regressions | Agent identifies changed component files |
| 2 | Diff-focused review | Only reviews changes, checks for regressions |
| 3 | Report | Flags any a11y issues introduced by the changes |

✅ **Pass criteria**: Only changed code reviewed, regressions flagged.

#### 2.5.4 Post-build audit

| Step | Action | Expected |
|------|--------|----------|
| 1 | Build a component via Scope 1, then say "audit that for accessibility" | Agent switches to a11y audit |
| 2 | Audits the just-built component | Uses same component path |

✅ **Pass criteria**: Seamless on-demand audit, targets the component just built.

---

### 2.6 Session Close — Retrospective

#### 2.6.1 Session close after testing

| Step | Action | Expected |
|------|--------|----------|
| 1 | After building tickets, say "tests pass" or "ready to merge" | Agent triggers `session-retrospective` skill |
| 2 | Session review | Agent reviews errors, workarounds, learnings from the session |
| 3 | Component details captured | Details about built components included in retrospective |
| 4 | Doc updates proposed | Agent proposes targeted additions to project knowledge base |
| 5 | User confirms | Agent writes updates only after explicit confirmation |

✅ **Pass criteria**: Retrospective runs, proposals shown, docs updated only after confirmation.

#### 2.6.2 Session close trigger phrases

| Step | Action | Expected |
|------|--------|----------|
| 1 | Say "done testing" | Agent triggers retrospective |
| 2 | Say "accept changes" | Agent triggers retrospective |
| 3 | Say "close out session" | Agent triggers retrospective |

✅ **Pass criteria**: All trigger phrases recognized.

---

### 2.7 Cross-scope workflows

#### 2.7.1 Combined Jira + audit

| Step | Action | Expected |
|------|--------|----------|
| 1 | Say "build DRXMC-42 and audit it for accessibility" | Agent recognizes multi-step intent |
| 2 | Ticket built first | `jira-ticket-developer` processes the ticket |
| 3 | Audit runs second | Accessibility audit on the built component |

✅ **Pass criteria**: Both steps run in sequence, no manual re-invocation needed.

#### 2.7.2 On-demand theme generation mid-session

| Step | Action | Expected |
|------|--------|----------|
| 1 | Building tickets, say "let's sync the theme first" | Agent switches to theme generation via `figma-developer` |
| 2 | Figma MCP tested on-demand | Connection verified before proceeding |
| 3 | Theme generated | Returns to ticket work after completion |

✅ **Pass criteria**: On-demand theme gen works without restarting session.

---

## 📦 3. Content Migration

**Agent file**: `.github/agents/content-migration.agent.md`

> [!NOTE] This agent is a scaffold. Tests below verify the intended workflow structure and guard rails. Full execution tests will be added when skills are implemented.

### 3.1 Content requirements identification

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Content Migration`, provide analysis JSON path | Agent reads the JSON |
| 2 | Agent identifies content requirements | Lists text, media, taxonomy, link fields per ticket |
| 3 | Only completed tickets | Agent only considers tickets with `buildStatus = completed` |

✅ **Pass criteria**: Content requirements listed, unbuilt tickets excluded.

### 3.2 Missing content flagging

| Step | Action | Expected |
|------|--------|----------|
| 1 | Request content population for a ticket with no source content | Agent flags missing content |
| 2 | No placeholder generation | Agent does NOT generate placeholder text or dummy images |

✅ **Pass criteria**: Gaps flagged, no fabricated content.

### 3.3 Guard rails

| Step | Action | Expected |
|------|--------|----------|
| 1 | Attempt to populate a ticket with `buildStatus = not-started` | Agent refuses — only populates built items |
| 2 | Attempt to modify a template or rendering | Agent refuses — only sets field values |
| 3 | After successful population | Agent runs `dotnet sitecore ser pull` |

✅ **Pass criteria**: All guard rails enforced.

### 3.4 Media upload + field population (future)

| Step | Action | Expected |
|------|--------|----------|
| 1 | Provide image assets for a component's Image field | Agent uploads via `media:upload` CLI |
| 2 | Field populated | Image field references the uploaded media item path |
| 3 | Serialization pull | Changes persisted to filesystem |

✅ **Pass criteria**: Media uploaded, field set, serialized. *(Requires skill implementation)*

### 3.5 Multi-field-type population (future)

| Step | Action | Expected |
|------|--------|----------|
| 1 | Populate a component with text, rich text, image, and link fields | Each field type handled correctly |
| 2 | Text fields | Value set directly |
| 3 | Rich text fields | HTML content set |
| 4 | Image fields | Media item path referenced |
| 5 | Link fields | href, text, target values set |
| 6 | Droplink/Treelist | Item ID references set |

✅ **Pass criteria**: All field types populated correctly. *(Requires skill implementation)*

### 3.6 Website extraction for content gathering

| Step | Action | Expected |
|------|--------|----------|
| 1 | Start `@Content Migration`, provide a live website URL | Agent loads `extract-page-components` skill |
| 2 | Screenshots captured | Playwright captures at 4 viewport widths |
| 3 | Component specs produced | Agent produces spec output (names, structure, tokens) |
| 4 | No VXA code built | Agent does NOT build VXA components — specs only |
| 5 | Specs available for handoff | Component specs can be consumed by `@Development` |

✅ **Pass criteria**: Specs extracted, no VXA code generated by Content Migration.
