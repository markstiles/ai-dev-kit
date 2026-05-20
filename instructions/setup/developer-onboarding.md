# VXA Developer Onboarding

> Use this checklist to complete your first ticket with VS Code Copilot and VXA custom agents.

---

## 1. What this workflow does

The VXA workflow is a phase-based agent pipeline for Sitecore XM Cloud delivery.

Use it to build from Jira tickets:

- Components
- Page templates
- Enumerations

Typical output:

- Next.js files
- Sitecore items
- Local commits by milestone

## 2. Prerequisites and tools

Complete each check before you start.

| Tool                     | Verify with                                      | Expected output                        | Install if missing                           |
| ------------------------ | ------------------------------------------------ | -------------------------------------- | -------------------------------------------- |
| VS Code                  | Open VS Code                                     | App launches                           | https://code.visualstudio.com                |
| GitHub Copilot extension | VS Code -> Extensions -> search "GitHub Copilot" | Extension listed as Installed          | VS Code marketplace: search "GitHub Copilot" |
| GitHub Copilot Chat      | Open Chat view in VS Code                        | Chat input appears and accepts prompts | Included with GitHub Copilot extension       |
| Jira access              | Open your project in Jira                        | Project board loads                    | Request from team lead                       |
| Figma seat               | Open Figma, open the project file                | File opens (not "Request access")      | Request from team lead                       |
| Sitecore CLI             | `dotnet sitecore --version`                      | `Sitecore CLI 5.x.x`                   | `dotnet tool install -g Sitecore.CLI`        |
| Node.js                  | `node --version`                                 | `v24.11.1`                             | https://nodejs.org                           |

> Required access: Jira and Figma seats must be active before your first session.

## 3. MCP server setup

MCP servers let agents call Figma and Jira.

### Figma MCP

1. In VS Code, open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`)
2. Run **MCP: List Servers**
3. Find `figma` -> click **Connect**
4. Complete OAuth in browser
5. Verify in Copilot Chat: `Use the Figma MCP to return my current user info`
   - Expected: tool call returns your Figma name and email
   - If not: disconnect/reconnect `figma` in **MCP: List Servers**

### Atlassian (Jira) MCP

1. Open Command Palette
2. Run **MCP: List Servers**
3. Find `com.atlassian/atlassian-mcp-server` -> click **Connect**
4. Complete OAuth in browser
5. Verify in Copilot Chat: `look up my Jira account ID`
   - Expected: your Atlassian account ID (UUID)
   - If not: disconnect/reconnect and choose the correct org

### MCP auth troubleshooting

| Symptom                                 | Fix                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Server listed but will not connect      | Reload VS Code (`Cmd+Shift+P` -> **Developer: Reload Window**) and retry |
| OAuth completes but verification fails  | Disconnect, reconnect, and select the correct org/workspace              |
| Server not listed                       | Confirm `.vscode/mcp.json` exists at repo root, then reload VS Code      |
| OAuth window is blank or redirect fails | Allow pop-ups for OAuth domain or use another browser                    |
| Was working, now fails                  | Token likely expired; disconnect and reconnect                           |

## 4. Agent map

Select custom agents from the Copilot Chat agent selector dropdown, or type `@AgentName`.

### Selecting agents in Copilot Chat

1. Open Copilot Chat in VS Code
2. Click the agent selector dropdown
3. Choose `@Setup` for new project bootstrap
4. Choose `@Development` for ticket builds
5. Enter your prompt

Quick rule:

- Use `@Setup` once per new engagement
- Use `@Development` for daily delivery

| Agent                 | When to use                                   | What it produces                                        |
| --------------------- | --------------------------------------------- | ------------------------------------------------------- |
| `@Setup`              | First-time onboarding of a new engagement     | `.solution/project-config.json`                         |
| `@Project Management` | Analyze project backlog before development    | Manifest + analysis JSON in `.solution/projects/`       |
| `@Development`        | Build from one or more Jira tickets           | Component/page/enumeration outputs + commits            |
| `@Content Migration`  | Migrate external content into Sitecore        | Export/plan/import definitions                          |
| `@DesignSystem`       | Sync token changes from Figma                 | Theme CSS, font config, text utilities, component rules |
| `@Diagnostics`        | Audit workflow health and instruction quality | Read-only diagnostic report                             |

### When to run Project Management first

If backlog is large, run `@Project Management` first.
If work is a single ticket or small batch, start with `@Development`.

## 5. First session checklist

Use this flow for one ticket with `@Development`.

### Before you start

- Finish Sections 2 and 3
- Have a real Jira ticket key (example: `PROJ-42`)
- Confirm clean working tree with `git status`
- Open repo in VS Code

### Step 1: Select the agent

Open Copilot Chat and select `@Development`.

### Step 2: Wait for preflight

Wait until the preflight table is complete.
All required checks must pass before build steps.

Healthy example:

```
| Check | Status | Details |
|---|---|---|
| CLI env | ✓ | dotnet sitecore 5.x.x |
| Node | ✓ | v24.11.1 |
| MCP: Figma | ✓ | Connected as Your Name |
| MCP: Atlassian | ✓ | Account ID: abc-123 |
| Jira project key | ✓ | DRXMC |
| Project knowledge | ✓ | .solution/project-config.json found |
```

If any check fails, fix it and re-run preflight.

### Step 3: Choose scope

Choose scope `1` (single ticket):

```
1. Single ticket - Build Sitecore items + Next.js code from one Jira ticket key
2. Multiple tickets - Build a set of Jira tickets
3. Project Management - Process a Project Management JSON
```

### Step 4: Provide ticket key

Enter your ticket key, then confirm ticket classification.
If classification is wrong, correct it before continuing.

### Step 5: Confirm branch gate

Agent creates a feature branch, for example:

```
feature/proj-42-event-promo-card
```

Optional check: `git branch`.

### Step 6: Monitor build

Expected actions:

- Read Figma URL and extract tokens when present
- Create Sitecore items with `dotnet sitecore ser push`
- Generate Next.js files in `headapps/nextjs-content-sdk/src/components/vxa/`
- Run `dotnet sitecore ser pull` after each CLI item operation

If a command fails, fix the issue and tell agent to retry.

### Step 7: Confirm commit checkpoint

Agent stages related files and creates a milestone commit, for example:

```
PROJ-42 - scaffold EventPromoCard component and Sitecore template
```

Commit is local unless you push.

### Step 8: Close session

Say:

```
close out session
```

Review retrospective suggestions and approve only accurate entries.

## 6. Common workflows

### Multi-ticket batch (2-10 tickets)

1. Select `@Development`
2. Pass preflight
3. Choose scope `2`
4. Provide keys: `PROJ-42 PROJ-45 PROJ-109`
5. Review build plan order
6. Confirm and build sequentially
7. Confirm per-ticket commit checkpoints
8. Close with `close out session`

### Project Management pipeline (large backlog)

**Phase 1 - discovery (once):**

1. Select `@Project Management`
2. Provide Jira project key
3. Generate `.solution/projects/{KEY}-manifest.json`
4. Review summary

**Phase 2 - processing (resumable):**

1. Run Phase 2
2. Generate per-ticket JSON in `.solution/projects/{KEY}-tickets/`
3. If interrupted, restart and resume

**Phase 3 - aggregation (once):**

1. Run Phase 3
2. Generate `.solution/projects/{KEY}.json`
3. Use with `@Development` Scope 3

### Bootstrap new project engagement

1. Select `@Setup`
2. Provide Jira key, Figma URL, and site name
3. Generate `.solution/project-config.json`
4. Run `@Project Management` for backlog analysis
5. Use `@Development` Scope 3 for ticket build order

> One-time setup: once `.solution/project-config.json` exists, skip `@Setup`.

### Bootstrap a new project engagement

Use when you are starting on a brand new client project that has never been configured in this repo.

1. Start a new chat: `@Setup`
2. The agent asks for your Jira project key, Figma file URL, and site name — have these ready from your team lead
3. It writes `.solution/project-config.json` with those values
4. Once complete, run `@Project Management` to analyze the Jira backlog (see recipe above)
5. Then use `@Development` Scope 3 to build tickets in dependency order

> **One-time only.** Once `.solution/project-config.json` exists, skip `@Setup` — `@Project Management` and `@Development` read it automatically at startup.

---

### Design system sync

> **Required:** Token extraction uses the Figma MCP. You need either a **Figma Dev seat** with the **local Figma desktop app running**, or exported variable JSON files provided by a team member with a **full Figma seat**. Without one of these, the sync step will fail.

1. Select `@Development`
2. Pass preflight
3. Prompt: `sync design system` (or provide Figma URL)
4. Review generated token/theme changes
5. Confirm commit checkpoint

## 7. Troubleshooting

Use this for workflow-level issues. For broader setup issues, see `.github/instructions/setup/troubleshooting.instructions.md`.

| Symptom                                     | Cause                                   | Fix                                                                         |
| ------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------- |
| Figma MCP not connecting                    | OAuth incomplete or expired             | Disconnect/reconnect `figma` in **MCP: List Servers**                       |
| Atlassian MCP returns wrong project         | Wrong org selected                      | Disconnect/reconnect Atlassian MCP with correct org                         |
| Preflight fails: Jira project key not found | Missing `.solution/project-config.json` | Run `@Setup`, then re-run `@Development`                                    |
| Preflight fails: CLI env                    | Sitecore CLI missing/not on PATH        | Install Sitecore CLI, restart terminal, re-run preflight                    |
| Sitecore CLI fails mid-session              | Expired auth token                      | Run `dotnet sitecore cloud login`, retry command                            |
| Agent stops mid-build                       | Context limit during long run           | Re-open Copilot Chat, re-select agent, continue with existing manifest/path |
| Unrelated files staged                      | Broad add command used                  | Unstage unrelated files, then continue commit                               |
| Styles stale after token sync               | Next.js cache                           | Clear `.next` and restart dev server                                        |

## 8. Maintaining AI instructions

Instruction and workflow files live in:

- `.github/agents/*.agent.md`
- `.github/skills/*/SKILL.md`
- `.github/instructions/**/*.instructions.md`

### @Diagnostics workflow checks

Use `@Diagnostics` when behavior looks wrong or after major instruction changes.

How to run:

1. Select `@Diagnostics`
2. Prompt with one of:
   - `diagnose my workflow`
   - `audit the agents`
   - `full audit`
   - `workflow health check`

Output:

- Read-only diagnostic report with severity, file:line refs, and recommended fixes

Next step after diagnostics:

- Use `/workflow-fix` to apply approved fixes from the diagnostic report. `@Diagnostics` identifies issues; `/workflow-fix` is the remediation path.

### session-retrospective learnings

Run at end of sessions that used commands, MCP calls, or debugging.

Trigger:

```
close out session
```

Behavior:

1. Summarizes failures/workarounds/learned behavior
2. Proposes documentation updates
3. Waits for approval
4. Writes only approved entries

> Use retrospective when something went wrong or you want to improve future sessions. If the session ran cleanly with nothing to capture, you can skip it.

