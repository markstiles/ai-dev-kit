# Sitecore Authoring CLI

The `@velir/cli` package provides a CLI and programmatic API for creating and managing Sitecore items via the Authoring GraphQL API. It replaces manual PowerShell ISE scripts with direct GraphQL calls that agents can execute in the terminal.

## Location

`packages/cli/` — the authoring commands are registered under `packages/cli/src/authoring/`.

## When to Use

Use this CLI **instead of generating SPE PowerShell scripts** whenever the agent needs to create Sitecore items (templates, renderings, placeholder settings, branch templates, etc.) during component generation. The CLI commands can be run directly in the terminal and the agent should execute them sequentially to build up the full rendering structure.

## Three API Domains

The Sitecore Authoring GraphQL API exposes three distinct type systems. Choose the right domain for each operation:

### 1. Template API (preferred for templates)

Use `template:*` commands when creating **datasource templates**, **page templates**, **base templates**, and **rendering parameters templates**. The template API creates a full template with sections and fields in a single call — this is always preferred over creating the template piece by piece with the item API.

**When to use:** Any time you need a template with sections and fields.

### 2. Media API

Use `media:*` commands when dealing with **icons** and **images**. Components often have an icon associated with them in the Sitecore Pages editor, and occasionally you'll need to upload the actual image file from the ticket into the media library.

**When to use:** Uploading component icons, checking if a media item exists.

### 3. Item API (fallback for everything else)

Everything in Sitecore is an item — just like everything in an object-oriented language is an object. For all cases where a specific typed API doesn't exist, use the generic item API. Examples include:

- **Rendering definitions** (JSON Rendering items)
- **Placeholder settings**
- **Partial and page design items**
- **Branch templates** (the branch item structure)
- **Site setup items** (Add Items)
- **Dictionary entries**
- **Folders** (rendering folders, placeholder settings folders)

**When to use:** Any item that isn't a template or media item.

## Authentication

The CLI loads environment variables from `packages/cli/.env` (via dotenv) and resolves Sitecore authentication in priority order:

1. **Explicit flags**: `--cm`, `--api-key`, `--token`
2. **Environment variables**: `SC_CM_URL`, `SC_ACCESS_TOKEN`
3. **`.sitecore/user.json`**: reads `endpoints.xmCloud.accessToken` automatically

Copy `packages/cli/.env.example` to `packages/cli/.env` and fill in your values. The `.env` file is gitignored.

For cloud environments, ensure you have a valid access token via `dotnet sitecore login` first.

### Jira Attachment Downloads

The `media:download`, `media:upload-url`, and `jira:attachments` commands authenticate to Jira's REST API automatically. Add these to your `.env` file:

```
JIRA_USER_EMAIL=your.email@company.com
JIRA_API_TOKEN=your-api-token
```

Create an API token at: https://id.atlassian.com/manage-profile/security/api-tokens

When both are set and the download URL contains `atlassian.com` or `atlassian.net`, the CLI automatically adds Basic auth. No `--header` flag is needed.

The **Preflight agent** validates that these credentials are present and working. If they are missing or invalid, preflight will report a failure before any build work begins.

### Authentication Troubleshooting

When a CLI command fails with `"The current user is not authorized to access this resource."`, `AUTH_NOT_AUTHENTICATED`, `401 Unauthorized`, or other token-related errors, the cause is almost always an **expired access token**. Do NOT explore the codebase, read source code, try alternative approaches, or repeatedly run the command. Follow this procedure immediately:

1. Stop attempting to run CLI commands.
2. Ask the user to explicitly run `dotnet sitecore login` from the repository root. Inform them this opens a browser-based login flow.
3. If they are connecting to a non-local environment and have `SC_ACCESS_TOKEN` set in `packages/cli/.env`, ask them to update it with the new token. Alternatively, if they remove or comment it out, the CLI will rely on the newly generated `.sitecore/user.json` token.
4. Once the user confirms login is complete, re-run the failed CLI command exactly **once**.

**Do NOT:** try to debug the GraphQL client, inspect HTTP responses, modify auth code, or search for workarounds. Token expiry is the root cause in virtually all auth failures on local containers.

## Standard Values

**Every template created via `template:ensure` or `rendering:*` commands MUST have a `__Standard Values` item.** Always pass `--standard-values` when using `template:ensure` directly. The `rendering:datasource`, `rendering:parameters`, and `rendering:folder` commands create standard values automatically.

Standard values are required for:
- Insert options (`__Masters`) — controls which child items can be created
- Default field values — pre-populated when a content author adds the component
- Renderings layout — the default presentation details for the template

## Critical Rules for Agents

These rules apply to ALL agents that use the Sitecore Authoring CLI. Agents **must not** deviate from these rules.

### CLI-First, Always
- **ALL Sitecore items are created via CLI commands only.** The CLI creates items in the Sitecore database, then `dotnet sitecore ser pull` serializes them to `.yml` files.
- **NEVER edit `.yml` serialization files directly.** These files contain system-generated IDs, timestamps, and field references that must come from Sitecore. Manually editing them corrupts the data.
- **NEVER modify serialization configuration** (`vxa.module.json`, `nextjs-starter.module.json`, `sitecore.json`). The serialization paths are already configured and cover all item types. If `ser pull` doesn't capture an item, the item path is wrong — not the config.

### Stay Focused — Do Not Explore
- **Do NOT read the CLI source code** (`packages/cli/src/authoring/`). The instruction files document all commands, arguments, and behavior. If a command isn't working, report the error — don't reverse-engineer the implementation.
- **All rendering commands (`rendering:datasource`, `rendering:branch`, `rendering:folder`, `rendering:variant`, `rendering:site-setup`, `rendering:parameters`, `rendering:create`, `rendering:placeholder`, `rendering:dictionary`) and `jira:attachments` are documented in [xmc-authoring-cli-commands.instructions.md](xmc-authoring-cli-commands.instructions.md).** Do not search for them in `xmc-renderings.instructions.md` — that file contains domain-specific guidance (naming rules, resolver selection, data model analysis) not the command reference.
- **Do NOT search for or study existing component files** to understand the Sitecore item creation process. The instructions are the single source of truth.
- **Do NOT check `.env` files** or auth configuration. The CLI loads auth automatically. If auth fails, follow the Authentication Troubleshooting steps above.
- **Do NOT check repo memory** for CLI or authoring information. Everything needed is in the instruction files.
- **Do NOT re-read instruction files** that are already loaded with your agent.

## Cross-Platform Terminal Commands

The CLI output is plain text. When you need to truncate output in the terminal, use the platform-appropriate command:

| Platform | Command |
|----------|---------|
| Windows PowerShell | `... \| Select-Object -First 30` |
| macOS / Linux (bash/zsh) | `... \| head -30` |

**Never use `head` in PowerShell** — it is not a built-in cmdlet and will fail. Always use `Select-Object -First N` when running on Windows.

> **CLI command reference and constants** (item/template/media/rendering commands, TEMPLATE_IDS, ITEM_IDS, PATHS, RESOLVERS, BASE_FIELD_TEMPLATES, BASE_RENDERING_TEMPLATES) have been moved to [xmc-authoring-cli-commands.instructions.md](xmc-authoring-cli-commands.instructions.md). Load that file when you need to look up command syntax, flags, or constant values.

## GUID Format Notes

- The Authoring API returns IDs as **raw 32-character hex** (e.g., `58028ff0c3b44e6b81ba9749dde663a9`)
- Mutations require **braced-hyphenated GUIDs** (e.g., `{58028FF0-C3B4-4E6B-81BA-9749DDE663A9}`)
- The CLI and API functions handle this conversion automatically — you can pass GUIDs in any format
- When using `TEMPLATE_IDS` or `ITEM_IDS` constants, they are already in braced-hyphenated format

---

## Serialization Pull

After all CLI commands have finished creating items in the Sitecore database, you **must** run a serialization pull to write those changes to the filesystem:

```bash
dotnet sitecore ser pull
```

This retrieves all items covered by the serialization modules defined in `authoring/items/vxa.module.json` and writes them as `.yml` files under `authoring/items/`. The serialized paths include templates, branches, renderings, placeholder settings, settings, and media.

This step is **required** — without it, the database changes exist only in the running CM instance and will not be committed to source control or deployed via CI/CD.

**Prerequisites:**
- You must be authenticated. Run `dotnet sitecore login` first if you haven't already.
- The command must be run from the repository root (where `sitecore.json` lives).
- If `dotnet sitecore ser pull` fails due to an authentication or token expiration error, run `dotnet sitecore login` to re-authenticate. This opens a browser-based login flow that the user must complete manually. Once the user confirms login is complete, re-run `dotnet sitecore ser pull`.
