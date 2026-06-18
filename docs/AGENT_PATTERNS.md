# Agent Patterns

## MCP Preflight

- Before starting Jira-driven implementation, verify Atlassian MCP connectivity first. In this session, ticket retrieval only succeeded after MCP startup.
- Treat MCP readiness as a hard gate for ticket workflows to avoid partial context gathering from local fallbacks.
- When bootstrapping a new project over an existing VXA repo, the old `design-system-state.json` may persist from the prior project. The preflight phase should compare `state.fileKey` against the active project's fileKey in `project-config.json` and reset state if they differ.
- MCP servers can be registered in multiple locations (user settings, workspace `.vscode/mcp.json`, global config). Do not rely on parsing any single config file to determine connectivity. The only reliable test is calling the tools directly: call `figma/whoami` and `atlassian/lookupJiraAccountId` in parallel and use their success/failure as the health signal.
- When an orchestrator sub-agent exits without writing state (e.g., context exhausted mid-component), patch `design-system-state.json` directly via `node --input-type=module` using `fs.readFileSync` / `fs.writeFileSync`. Always verify the patch landed with `node "$HOME/.claude/cli/bin/cli.js" design-system:state next` before continuing.

## MCP Artifact Handling

- Jira MCP may return large responses as artifact files instead of inline payload.
- When this occurs, read the generated artifact path first and parse the issue fields from that file as the source of truth.
- Do not assume the first tool response body contains the full issue payload.
- Figma Plugin API via `use_figma` truncates large JSON payloads at ~20KB. When extracting all variables from a file, split requests by collection or category and reassemble client-side. Do not attempt a single bulk extraction.
- Figma MCP `get_variable_defs` also truncates at ~20KB. The Token Reference page fallback adds complexity without reliability. Prefer chunked `get_variable_defs` calls (one collection at a time) as the sole extraction strategy. Consider removing Token Reference from the workflow entirely.

## Figma-to-VXA Execution Pattern

- Reliable sequence for component implementation:
  1. Retrieve design structure with get_design_context.
  2. Retrieve visual reference with get_screenshot.
  3. Translate output into VXA conventions, including Sitecore field components, color scheme utilities, and project token classes.
- Do not paste raw generated Tailwind-heavy output directly into the codebase without adapting to existing VXA component patterns.
- `mcp_figma_get_metadata` with `nodeId: "0:1"` (page root) returns an "invalid node ID" error for some Figma files. Always use a real node ID from the Figma URL parameter rather than the synthetic page root ID.
- When a design system sync detects large-scale palette changes (e.g., Brand B shifting from blue to neutral gray), log the change in `colors.instructions.md` so downstream component builders know the semantic intent shifted.
- The token extraction phase can report `status: complete` while the underlying theme CSS files retain stale `@figmaFileKey` headers from a previous project. Always verify the `@figmaFileKey` comment in generated CSS matches the active project's fileKey after token extraction.
- The fonts phase reads font families from extracted token data, not from Figma directly. If tokens were extracted from a stale or wrong file, fonts will also be wrong. The font phase should validate against the current Figma file's text styles, not just trust cached token output.

## Terminal Output Retrieval

- PowerShell commands in `run_in_terminal` with `mode=sync` may finish but have their output truncated or missed when the buffer is large. After a sync command returns, always call `get_terminal_output` to read the full result before re-issuing the same command.
- Never re-run an identical command without first checking whether the previous run already produced the expected output.

## Jira API Access

- Use the CLI command `jira:attachments <ISSUE-KEY>` for listing Jira ticket attachments. It handles auth and redirects automatically.
- Do **not** use raw PowerShell `Invoke-RestMethod` or Node.js `https.get` for Jira API calls — the CLI centralizes auth via `JIRA_USER_EMAIL` + `JIRA_API_TOKEN` from `packages/cli/.env`, which is validated by the Preflight agent.

## PowerShell vs Unix Commands

- This workspace runs PowerShell (pwsh), not bash. Unix commands like `tail`, `head`, `grep` are not available.
- Use PowerShell equivalents:
  - `tail -5` → `Select-Object -Last 5`
  - `head -5` → `Select-Object -First 5`
  - `grep "pattern"` → `Select-String -Pattern "pattern"`

## Working Directory Management

- The `run_in_terminal` tool preserves cwd across commands. Running `cd packages/cli` twice in succession navigates to `packages/cli/packages/cli` (which doesn't exist).
- Always use absolute paths or invoke the CLI from the workspace root: `node packages/cli/bin/cli.js <command>`.
- Never chain `cd` with relative paths across multiple terminal invocations.

## Forward-Looking Recommendations

- Add a lightweight helper flow for quickly opening MCP artifact files when large responses are offloaded to disk.