---
applyTo: "**"
description: "Guidelines detailing how to interact with the Kontent.ai CMS using MCP tools and migration best practices."
---

# Kontent.ai Integration & Migration Guidelines

This document captures essential knowledge for querying and managing content into the Kontent.ai environment, utilizing the local MCP server.

## 1. MCP Server Usage (`kontent-ai-stdio`)
- The MCP server is configured in `.vscode/mcp.json`.
- It executes via local npx (`@kontent-ai/mcp-server`) and relies on two VS Code `${input:...}` prompts: `KONTENT_ENVIRONMENT_ID` and `KONTENT_API_KEY`. These are entered once when the server starts and cached by VS Code for the session.
- **Troubleshooting**: If the MCP server returns "not a valid GUID", the cached environment ID was likely a human-readable name instead of the raw UUID. Clear the cached value by opening the Command Palette → **MCP: Reset Cached Input** (or reload the VS Code window to re-trigger the prompt).

## 2. Credential Storage for Skill Scripts
- Migration scripts (Node.js) load credentials from **`.vscode/.env`** — a git-ignored file stored alongside the MCP config.
- **One-time setup:** Copy `.vscode/.env.example` to `.vscode/.env` and fill in the two values:
  ```
  KONTENT_ENVIRONMENT_ID=<your-project-guid>
  KONTENT_API_KEY=<your-management-api-key>
  ```
- **Why `.vscode/.env`?** It lives next to `mcp.json` (easy to find when debugging), is covered by `.gitignore`, and the `.env.example` template committed alongside it documents exactly what's needed.
- Scripts use `scripts/load-env.mjs` to auto-discover this file by walking up the directory tree. If `.vscode/.env` is missing, the script exits immediately with a clear message pointing to `.env.example`.
- Shell environment variables override `.vscode/.env` values (the loader does not clobber existing `process.env` entries).

## 2. Localization & Languages
- **Default Language**: `en` (Codename: `en`, ID: `00000000-0000-0000-0000-000000000000`)
- **Missing Variant Behavior**: When querying the Management API for a specific regional language variant (e.g., `ie` or `fr-fr`), you may receive a `103 Not Found` error. This indicates that while the global item container exists, a specifically localized text node has not yet been authored. In content delivery, this falls back seamlessly to the default `en` language, but during a migration, you must explicitly issue a Create/Update Variant command to populate the localized instance.
- **Shared Field Editing Rule**: Some fields are shared/non-localizable even when they appear on a localized item. A key example is the `Image URL` field on `Image` items. In these cases, only the default language variant (in this environment, `en`) can meaningfully own the value. Do not expect a regional variant update to persist a different value for that field. If a locale needs its own value, create a distinct item and point the localized parent reference at that item instead of reusing the shared one.

## 3. Migration Best Practices
- **Atomic Deconstruction (Recursive Ingestion Engine)**: When migrating HTML content from a flat web page, it must be deconstructed. Kontent prefers a bottom-up import execution sequence. You will typically need to parse the DOM to locate modular leaf content first (e.g., creating a `Text - rich` item for paragraphs, and an `Image` item for media) and then stitch their references together into the target wrapper nodes or parent container.
- **Finding Elements**: In the Kontent.ai MCP tools, nested items within rich text or arrays are represented by references (`{ "id": "uuid-here" }`). 
- **Variant Updates**: To update existing translated pages during migration:
  1. Determine if a localized variant exists (`get-content-item-variant`).
  2. If it does not, invoke `create-content-item-variant`. Make sure to always ensure the primary container item is created in the default language (`en`) before populating regional variants.
  3. If it does, ensure it's in a draft state via `create-new-content-item-variant-version` or `change-content-item-variant-workflow-step` before finally calling `update-content-item-variant`.
  4. Before relying on a localized variant update for a field, verify whether that field is localizable. If it is shared/non-localizable, perform the write on the default `en` item or create a dedicated referenced item for locale-specific content.

## 4. Bulk Extractions & SDK Scripting
When performing massive extraction commands (e.g., retrieving 10,000+ variants), the MCP context buffers can be quickly exhausted.
- **Node.js Decoupling**: For deep pagination and taxonomy generation, isolate the logic into standalone Node scripts utilizing the `@kontent-ai/management-sdk`.
- **Environment Targeting**: Do NOT pollute standard shell environment chains with `KONTENT_API_KEY`. Bind auth locally using `.env` injections (e.g., via `dotenv`). 
- **Auto-pagination**: When utilizing the SDK's list fetchers (e.g., `listLanguageVariantsOfContentType`), use the `.toAllPromise()` resolver to automatically traverse pages. Note that language variants inherently retrieve _all_ localizations simultaneously; limit your in-memory array footprints by strictly filtering on the required `targetLanguageId` inside your sync loop.