# VXA Copilot Workspace

This workspace contains the GitHub Copilot agent configuration, CLI tools, skills, and instructions for the Velir XM Cloud Accelerator (VXA) development workflow.

## Setup

### 1. Configure Environment Variables

Copy the CLI env example and fill in the required values:

```
cp cli/.env.example .vscode/.env
```

The `.vscode/.env` file is loaded automatically by the CLI at runtime. It is gitignored and never committed.

| Variable | Required | Description |
|---|---|---|
| `SC_CM_URL` | For Sitecore commands | CM host URL (e.g. `https://xmcloudcm.localhost`) |
| `SC_ACCESS_TOKEN` | For Sitecore commands | Bearer access token for XM Cloud auth |
| `SC_API_KEY` | For Sitecore commands | API key (alternative to access token for local) |
| `JIRA_USER_EMAIL` | For Jira commands | Your Atlassian account email |
| `JIRA_API_TOKEN` | For Jira commands | Jira API token — create at https://id.atlassian.com/manage-profile/security/api-tokens |
| `FIGMA_ACCESS_TOKEN` | For Figma commands | Figma personal access token — create at https://www.figma.com/developers/api |
| `FIGMA_URL` | For design system sync | Full Figma file URL with node-id |

> **Note:** `JIRA_USER_EMAIL` and `JIRA_API_TOKEN` are used for attachment downloads. Issue/ticket lookups use the Atlassian MCP server configured in `mcp-config.json` and do not require these variables.

### 2. Install and Build the CLI

```
cd cli && npm i && npm run build
```

### 3. MCP Servers

The workspace uses two MCP servers configured in `mcp-config.json`:

| Server | Purpose |
|---|---|
| `com.atlassian/atlassian-mcp-server` | Jira issue lookup, ticket data, comments |
| `figma` | Figma design context, screenshots, node inspection |

MCP authentication is handled via OAuth tokens stored in `mcp-oauth-config/`. Run `vxa PreflightMcp` to validate connectivity.

## Directory Structure

| Path | Description |
|---|---|
| `agents/` | Agent mode definitions (`.agent.md` files) |
| `skills/` | Skill instruction files (`SKILL.md`) |
| `instructions/` | Copilot instruction files (`.instructions.md`) |
| `cli/` | VXA CLI source code and build output |
| `docs/` | Architecture and workflow documentation |
| `evaluations/` | MLflow-based skill evaluation harness |
| `hooks/` | Git hooks and tracking scripts |

## CLI Quick Reference

```
node "$HOME/.claude/cli/bin/cli.js" --help                          # List all commands
node "$HOME/.claude/cli/bin/cli.js" TokenSync                       # Sync design tokens (default params)
node "$HOME/.claude/cli/bin/cli.js" ExportDictionary --json         # Export translation keys to JSON
node "$HOME/.claude/cli/bin/cli.js" design-system:state next        # Show next pending pipeline phase
node "$HOME/.claude/cli/bin/cli.js" audit:theme-css                 # Run theme CSS lockdown gate
node "$HOME/.claude/cli/bin/cli.js" PreflightMcp                    # Validate MCP server connectivity
node "$HOME/.claude/cli/bin/cli.js" jira:attachments <ISSUE-KEY>    # List attachments on a Jira issue
node "$HOME/.claude/cli/bin/cli.js" media:upload-jira-icon <KEY> <PATH>  # Upload Jira icon to Sitecore
```

See `cli/README.md` for the full command reference.
