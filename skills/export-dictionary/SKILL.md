---
name: "export-dictionary"
description: "Export all useTranslate dictionary keys and default values from the Next.js codebase. Use when seeding Sitecore dictionary items, auditing translation coverage, or preparing a dictionary JSON for content migration. Trigger phrases: 'export dictionary', 'get translation keys', 'export translate keys', 'run ExportDictionary', 'what dictionary keys exist'."
---

# Export Dictionary Skill

Scans `headapps/nextjs-content-sdk/src/**/*.{ts,tsx}` for all `useTranslate(key, defaultText)` calls and exports them as structured JSON — one entry per call site with `file`, `key`, and `defaultText`.

---

## When to Use

- After creating or updating components that use `useTranslate` — export to verify all keys are captured
- Before seeding Sitecore dictionary data source items — the JSON maps directly to dictionary entry fields
- When auditing translation coverage across the codebase
- When the user says "export dictionary", "what translation keys exist", or "generate DictionaryData"

---

## CLI Command

Use the compiled binary at `$HOME/.copilot/cli/bin/cli.js`:

```bash
# Print to console (default)
node $HOME/.copilot/cli/bin/cli.js ExportDictionary

# Write to DictionaryData.json in the current directory
node $HOME/.copilot/cli/bin/cli.js ExportDictionary --json

# Write to a specific file
node $HOME/.copilot/cli/bin/cli.js ExportDictionary --outfile path/to/output.json

# Print to console AND write to file
node $HOME/.copilot/cli/bin/cli.js ExportDictionary --json --console
```

### Options

| Option | Description |
|--------|-------------|
| *(none)* | Prints JSON to console (default) |
| `--console` | Explicitly print to console (combine with `--json` to do both) |
| `--json` | Write output to `DictionaryData.json` in the current working directory |
| `--outfile <path>` | Write output to the specified file path |

---

## Output Shape

The command returns a JSON array. Each entry corresponds to one `useTranslate()` call site:

```json
[
  {
    "file": "/absolute/path/to/headapps/nextjs-content-sdk/src/components/MyComponent/MyComponent.tsx:42",
    "key": "myComponent_ctaLabel",
    "defaultText": "Learn More"
  }
]
```

| Field | Description |
|-------|-------------|
| `file` | Absolute file path with line number (`path:line`) |
| `key` | The dictionary key string (first arg to `useTranslate`) |
| `defaultText` | The fallback/default text string (second arg to `useTranslate`) |

---

## Workflow

### Step 1 — Run the export

```bash
node $HOME/.copilot/cli/bin/cli.js ExportDictionary --json
```

This writes `DictionaryData.json` to the current working directory.

### Step 2 — Review the output

Open the generated JSON and verify:
- All expected component keys are present (format: `componentName_fieldName`)
- `defaultText` values match the intended fallback text
- No duplicate keys exist across components (duplicates share a Sitecore dictionary item)

### Step 3 — Use the output

**Seeding Sitecore dictionary items** — Each entry in the JSON maps to a Sitecore dictionary item:
- `key` → Item name and Key field
- `defaultText` → Phrase field (fallback value)

Use the [Sitecore Authoring CLI](../../instructions/content-system/xmc-authoring-cli.instructions.md) dictionary commands to create the corresponding Sitecore items, or hand off to the `xmc-content-population` skill.

**Content migration** — Feed `DictionaryData.json` directly to a migration script that creates or upserts Sitecore dictionary entries.

---

## Notes

- Only `useTranslate` calls imported from `@/hooks/use-translate` are scanned. Other translation patterns are not captured.
- The scanner uses ts-morph to resolve import aliases, so it correctly handles `import { useTranslate as t }` patterns.
- The scan path is hardcoded to `headapps/nextjs-content-sdk/src` — it does not scan outside this directory.
