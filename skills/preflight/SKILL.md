---
name: preflight
description: "Run adaptive development preflight checks (CLI env, dependencies, MCP servers, Jira project key, project knowledge, developer config, Git credentials). Always re-runs checks #3 and #4; skips previously passing checks. Writes per-check state to developer-config.json. Returns a structured pass/fail table."
model: sonnet
effort: low
---

# Preflight

Run environment checks and return a structured result. Do not build anything.

## Pre-check — Project Bootstrap

Before running any checks, verify `.solution/project-config.json` exists.

If **missing**: stop and report to the calling agent:
> "This project hasn't been bootstrapped yet. Invoke `@Setup` via the Agent tool to collect project configuration before running preflight."

If **present**: proceed to check state loading.

---

## Check State Loading (Smart Re-run)

Read `.solution/developer-config.json` if it exists. Look for a `preflight.checks` object.

**First run** (no `preflight.checks` found): run all checks (1–7).

**Subsequent runs** (`preflight.checks` exists):
- Always run Check 3 (MCP Servers) and Check 4 (Jira Project Key)
- Also run any check whose stored status is `fail` or `missing`
- Skip all other checks — carry their stored status and detail forward into the result table unchanged

Log at the top of the output:
```
ℹ️ Smart re-run: checks 3 and 4 always run. Re-running previously failed: {list or "none"}.
```

---

## Inputs

- `jiraProjectKey` — optional. Resolution order:
  1. Use the input value if provided.
  2. Read `.solution/project-config.json` → `projects.<KEY>`. If exactly one entry exists, use it. If multiple exist, ask the user which project to validate.
  3. If none found, ask the user and suggest running `@Setup`.

Before running Check 1, also read `.solution/developer-config.json` (if it exists) to resolve `skipSitecoreItems` for gating. If the file is missing or the key is absent, default to `skipSitecoreItems: false`.

---

## Checks

Run all required checks. Do not stop on failure — complete all required checks and report the full result.

---

### Check 1 — Sitecore CLI Environment

**Skip if** this check previously passed AND the current run is a smart re-run (not first run).

If `skipSitecoreItems: true`:
- Do NOT block on missing `.env`, missing `SC_CM_URL`, or failed Sitecore auth.
- Report Check 1 as PASS with note: `Skipped — skipSitecoreItems=true (frontend developer mode).`
- Omit Check 1 remediation steps from output.

If `skipSitecoreItems: false` or unknown, run the full check:

1. Verify `packages/cli/.env` exists.
2. Confirm it contains `SC_CM_URL`.
3. Confirm `packages/cli/dist/` exists. If not, run `cd packages/cli && npm run build`.
4. Run: `node packages/cli/bin/cli.js get /sitecore/content` to test authentication.
5. If it fails with "The current user is not authorized to access this resource." → FAIL.

---

### Check 2 — Project Dependencies & Build

**Skip if** this check previously passed AND the current run is a smart re-run.

1. Verify `node_modules` exists at repo root. If not, run `npm install`.
2. Verify `node_modules` exists in `headapps/nextjs-content-sdk/`. If not, run `npm install` there.
3. Run: `cd headapps/nextjs-content-sdk && npx tsc --noEmit 2>&1 | tail -5`
   Report any errors. Do NOT start dev servers.

---

### Check 3 — MCP Servers (always runs)

Do NOT check for MCP config files via CLI — MCP servers can be registered in multiple locations (global `~/.claude/settings.json`, project `.claude/settings.json`). The only reliable test is calling the tools directly.

**Run these two calls in parallel:**

1. `figma/whoami` — tests Figma MCP. On success, capture `plan` and `seat` for Check 6.
2. `atlassian/lookupJiraAccountId` — tests Atlassian MCP. Use the user email from `.solution/project-config.json` or a known account identifier.

**Wait for both, then evaluate:**

- **Figma**: success → `figmaMcpStatus: "connected"`, capture plan/seat. Failure → `figmaMcpStatus: "error"`, **blocking failure**.
- **Atlassian**: success → `atlassianMcpStatus: "connected"`. Failure → `atlassianMcpStatus: "error"`, **blocking failure**. No fallback — `lookupJiraAccountId` is the sole connectivity test.

**After the parallel calls**, if Atlassian connected, call `getAccessibleAtlassianResources` separately to extract `cloudId`, `siteUrl`, and `siteName` for Check 6. This is a data-collection step, not a connectivity test — its failure does not affect Check 3 status.

**Sitecore Marketing MCP** (non-blocking, only when cloud content population is needed):
- Call `marketer-mcp/list_sites` to confirm reachability.
- Failure → non-blocking warning: "Sitecore Marketing MCP unavailable — cloud content population will not work. Local Docker mode is unaffected."

**Confluence**: report config as `PRESENT` or `MISSING` (not tested here).

**Cache for Check 6:**
- `figmaPlan`, `figmaSeat`, `figmaMcpStatus`
- `atlassianCloudId`, `atlassianSiteUrl`, `atlassianSiteName`, `atlassianMcpStatus`

---

### Check 4 — Jira Project Key (always runs)

1. Resolve the key using the resolution order from **Inputs**.
2. If not found from any source → FAIL, note the user must run `@Setup`.
3. Validate by calling `getJiraProjectIssueTypesMetadata`.

---

### Check 5 — Project Knowledge

**Skip if** this check previously passed AND the current run is a smart re-run.

Attempt to read these files and confirm they are accessible:
- `CLAUDE.md`
- `instructions/global/solution-context.instructions.md`
- `instructions/component-files/nextjs-guidelines.instructions.md`
- `.solution/project-config.json`

**Status:** PASS if all files are accessible. WARN if any are missing — this is **not a blocking failure**.

On WARN, include in the output:
> ⚠️ **Project Knowledge — Warning (non-blocking)**
> The following expected documentation files could not be found:
> - `{list of missing files}`
>
> **How to fix:** Pull the latest changes (`git pull`) to restore missing files. If files are absent after pulling, check Git history or re-clone the repository. Core instruction files ship with the VXA base repository.
>
> Development can continue, but you may see unexpected results if the agent references documentation that is absent.

---

### Check 6 — Developer Config

Read `.solution/developer-config.json` and determine the action based on its state:

| State | Action |
|---|---|
| File **missing** | Create it with defaults (`skipSitecoreItems: false`) + cached MCP data from Check 3. Report CREATED WITH DEFAULTS. |
| File **present**, missing any MCP probe fields | Refresh: merge cached MCP data from Check 3 into the existing file. Do NOT modify `skipSitecoreItems`. Report REFRESHED. |
| File **present**, all fields populated | No-op. Report PASS. |

**Write (or merge into) `.solution/developer-config.json`:**

```json
{
  "skipSitecoreItems": "<preserved or false>",
  "figmaPlan": "<starter|professional|org|enterprise|null>",
  "figmaSeat": "<viewer|dev|full|null>",
  "figmaMcpStatus": "<connected|unavailable|error>",
  "figmaProbedAt": "<ISO date>",
  "atlassianCloudId": "<cloudId or null>",
  "atlassianSiteUrl": "<site url or null>",
  "atlassianSiteName": "<site name or null>",
  "atlassianMcpStatus": "<connected|no-access|unavailable|error>",
  "atlassianProbedAt": "<ISO date>",
  "preflight": {
    "lastRun": "<ISO date>",
    "overall": "<pass|fail>",
    "checks": {
      "1": { "status": "<pass|fail|skipped>", "detail": "<note>", "lastRun": "<ISO date>" },
      "2": { "status": "<pass|fail|skipped>", "detail": "<note>", "lastRun": "<ISO date>" },
      "3_figma": { "status": "<pass|fail>", "detail": "<note>", "lastRun": "<ISO date>" },
      "3_jira": { "status": "<pass|fail>", "detail": "<note>", "lastRun": "<ISO date>" },
      "3_confluence": { "status": "<present|missing>", "detail": "<note>", "lastRun": "<ISO date>" },
      "4": { "status": "<pass|fail>", "detail": "<note>", "lastRun": "<ISO date>" },
      "5": { "status": "<pass|warn>", "detail": "<note>", "lastRun": "<ISO date>" },
      "6": { "status": "<pass|created|refreshed>", "detail": "<note>", "lastRun": "<ISO date>" },
      "7": { "status": "<pass|fail>", "detail": "<note>", "lastRun": "<ISO date>" }
    }
  }
}
```

**Merge rules:**
- Preserve any keys not listed above.
- Overwrite `figma*`, `atlassian*`, and `preflight` keys with freshly probed/computed values.
- Do NOT overwrite `skipSitecoreItems` if already set.
- For smart re-runs: merge only the checks that ran — carry forward stored values for skipped checks.

**Downstream guidance surfaced in Detail column:**
- `figmaSeat: "dev"` or `"viewer"` → note that `use_figma` is unavailable; design-system sync must use Path B (manual export).
- `atlassianCloudId` → downstream skills can skip calling `getAccessibleAtlassianResources` again.

**Fallback contract:** if this check fails completely, downstream skills use these defaults and continue:
```json
{
  "skipSitecoreItems": false,
  "figmaPlan": null,
  "figmaSeat": null,
  "figmaMcpStatus": "unavailable",
  "atlassianCloudId": null,
  "atlassianSiteUrl": null,
  "atlassianSiteName": null,
  "atlassianMcpStatus": "unavailable"
}
```

---

### Check 7 — Git Credentials

**Skip if** this check previously passed AND the current run is a smart re-run.

1. Run: `git remote -v` — no remote → FAIL immediately.
2. Run: `git fetch --dry-run 2>&1`:
   - `Authentication failed` / `Permission denied` → FAIL
   - `Could not resolve host` / `Connection refused` → WARN "network unreachable, credentials not verified"
3. Run: `git push --dry-run origin HEAD 2>&1`:
   - `Authentication failed` / `Permission denied` → FAIL
   - `no upstream branch` / `does not match any` → PASS (credentials valid if fetch succeeded)
   - `protected branch` / `denied to` → PASS with note "push blocked by branch protection, credentials are valid"
   - Network errors → same handling as fetch
4. Fetch succeeds + push succeeds (or fails only due to protection/no-upstream) → PASS.

---

## Output

### Result Table

Return exactly this format:

```
## Preflight Result

| # | Check | Status | Detail |
|---|-------|--------|--------|
| 1 | Sitecore CLI | PASS/FAIL/SKIPPED | {note} |
| 2 | Dependencies & Build | PASS/FAIL/SKIPPED | {note} |
| 3 | MCP: Figma (active) | PASS/FAIL | {plan + seat} |
| 3 | MCP: Jira (active) | PASS/FAIL | {note} |
| 3 | MCP: Confluence (config) | PRESENT/MISSING | {note} |
| 4 | Jira Project Key | PASS ({key}) / FAIL | {note} |
| 5 | Project Knowledge | PASS/WARN | {missing files or "all present"} |
| 6 | Developer Config | PASS / CREATED WITH DEFAULTS / REFRESHED | {plan + seat + cloudId + role summary} |
| 7 | Git Credentials | PASS/FAIL/SKIPPED | {note} |

OVERALL: PASS / FAIL
```

**OVERALL is FAIL** if any of the following are FAIL: Checks 2, 3, 4, 7, or Check 1 when `skipSitecoreItems: false`.
**WARN on Check 5 does not make OVERALL fail.**

If any checks are FAIL or MISSING, append a `## Remediation Steps` section:

```
## Remediation Steps

### {Check name} — FAIL
**Problem:** {what was observed}
**Fix:**
{matching remediation steps}
```

If OVERALL is PASS with no MISSING or WARN items, omit Remediation Steps entirely.

---

## Remediation Guide

### Check 1 — Sitecore CLI

| Failure | Remediation |
|---------|-------------|
| `packages/cli/.env` missing | `cp packages/cli/.env.example packages/cli/.env` then fill in `SC_CM_URL` from XM Cloud Deploy Portal → Environment → Developer Settings. |
| `.env` missing `SC_CM_URL` | Open `packages/cli/.env` and add the missing variables. |
| `get /sitecore/content` fails (unauthorized) | Run `dotnet sitecore login`. If `SC_ACCESS_TOKEN` is set in `.env`, update it with a fresh token or remove it to fall back to the local login token. |
| `dist/` missing | Run `cd packages/cli && npm run build`. |

### Check 2 — Dependencies & Build

| Failure | Remediation |
|---------|-------------|
| `node_modules` missing at repo root | Run `npm install` from the repository root. |
| `node_modules` missing in `headapps/nextjs-content-sdk/` | Run `npm install` from the repository root (Turborepo manages workspaces). |
| TypeScript errors | Review errors. Common causes: missing `.env.local`, outdated deps (`npm install`), or Node.js version mismatch (must be LTS — verify with `node --version`). |

### Check 3 — MCP Servers

| Failure | Remediation |
|---------|-------------|
| Jira `lookupJiraAccountId` fails | Run `! claude mcp list` to verify the Atlassian server is configured. Add or update the entry in `~/.claude/settings.json` under `"mcpServers"`. Verify your API token at https://id.atlassian.com/manage-profile/security/api-tokens. |
| Figma `whoami` fails | Run `! claude mcp list` to verify the Figma server is configured. Add or update the entry in `~/.claude/settings.json`. Verify your Figma personal access token at https://www.figma.com/developers/api#access-tokens. |
| Confluence config missing | Add the Confluence MCP server entry to `~/.claude/settings.json` under `"mcpServers"` (uses the same Atlassian API token as Jira). Non-blocking — tested on-demand when a ticket references Confluence. |

### Check 4 — Jira Project Key

| Failure | Remediation |
|---------|-------------|
| No project key found | Run `@Setup` to bootstrap the project — it collects and stores the key in `.solution/project-config.json`. |
| Key found but metadata fetch fails | Verify the key in `.solution/project-config.json`. Ensure Jira MCP is active (see Check 3 remediation). Confirm you have project access in Jira. |

### Check 5 — Project Knowledge

| Warning | Remediation |
|---------|-------------|
| Missing instruction files | Run `git pull` to restore. If still missing after pulling, check Git history or re-clone. These files ship with the VXA base repository. |
| `.solution/project-config.json` missing | Run `@Setup` to bootstrap the project. |

### Check 6 — Developer Config

| Outcome | Note |
|---------|------|
| Created with defaults | Not a failure. Edit `.solution/developer-config.json` or re-run `@Setup` to update role flags. |
| Figma seat is Dev or Viewer | `use_figma` unavailable — design-system sync will use Path B (manual export). |
| Atlassian returns no resources | `atlassianMcpStatus: "no-access"` — confirm the account is added to the correct Atlassian org. |

### Check 7 — Git Credentials

| Failure | Remediation |
|---------|-------------|
| No remote configured | `git remote add origin <REPO_URL>` |
| `git fetch` fails (auth) | HTTPS: re-authenticate via `git credential-manager`. SSH: verify key is loaded (`ssh-add -l`) and registered with the Git host. |
| `git push` fails (no write access) | Contact the project lead for Contributor/Write access. If using a fork, verify the remote points to your fork. |
| `Permission denied (publickey)` | `ssh-add ~/.ssh/id_ed25519` and confirm the public key is registered with the Git host. |
| `fatal: Authentication failed` | HTTPS credentials expired. Run `git credential reject` then retry, or update your personal access token. |
