---
name: kontent-ai-migration-tracker-link-checker
description: >
  Reads a migration tracker workbook, treats the `master` tab as the baseline
  Kontent.ai structure, then analyzes each locale tab to count net-new pages and
  identify renamed paths by comparing Kontent URLs in column E against website
  HTML URLs in column F after locale-prefix normalization.
---

# Kontent.ai Migration Tracker Link Checker

## Purpose
This skill analyzes an Excel migration tracker workbook to answer two questions per locale sheet:

1. How many pages were created net new relative to the `master` tab?
2. Which paths appear to have been renamed when comparing:
   - column `E` = Kontent.ai URL
   - column `F` = website HTML URL, including the locale prefix

## Assumptions
- The workbook contains a `master` sheet that represents the baseline content structure.
- Each non-`master` locale sheet is named after the language/locale code it represents.
- Column `E` contains the final Kontent.ai URL.
- Column `F` contains the original website HTML URL and includes the locale prefix.

## What The Script Produces
For each locale sheet, the report includes:
- total rows with data
- total rows with a Kontent URL
- total rows with a source HTML URL
- `netNewPages`: locale Kontent URLs not found in the `master` sheet
- `renamedPaths`: rows where normalized source path and normalized Kontent path differ

## Usage
Run the script with the workbook path and optionally an output path:

```bash
python "$HOME/.copilot/skills/kontent-ai-migration-tracker-link-checker/scripts/checker.py" <workbookPath> [outputReportPath]
```

Example:

```bash
python "$HOME/.copilot/skills/kontent-ai-migration-tracker-link-checker/scripts/checker.py" \
  FOREX-migration-tracker.xlsx \
  migration-tracker-link-report.json
```

If `outputReportPath` is omitted, the script writes:

```text
<workbook-directory>/<workbook-name>.link-check-report.json
```

## Output Shape

```json
{
  "generatedAt": "<ISO timestamp>",
  "workbook": "FOREX-migration-tracker.xlsx",
  "masterSheet": "master",
  "master": {
    "totalRows": 1000,
    "uniqueKontentPaths": 950
  },
  "locales": {
    "en-us": {
      "totalRows": 1035,
      "rowsWithKontentUrl": 1004,
      "rowsWithSourceUrl": 997,
      "netNewPages": 54,
      "renamedPaths": 17,
      "renamed": [
        {
          "row": 24,
          "kontentUrl": "/master/some-destination/",
          "sourceUrl": "/en-us/some-source/",
          "normalizedKontentPath": "/some-destination",
          "normalizedSourcePath": "/some-source"
        }
      ],
      "netNew": [
        {
          "row": 81,
          "kontentUrl": "/master/new-page/",
          "normalizedKontentPath": "/new-page"
        }
      ]
    }
  }
}
```

## Decision Rules
- Sheet names are matched case-insensitively.
- The `master` sheet is excluded from locale analysis.
- Empty rows are ignored.
- Source URL normalization strips the locale prefix derived from the sheet name.
- Kontent URL normalization strips leading locale-like prefixes such as `/master` for path comparison.
- A row counts as `renamed` only when both normalized paths are present and different.
- A row counts as `net new` when its normalized Kontent path is not present in the normalized `master` path set.

## Notes
- This skill does not mutate the workbook.
- This is intended as a reporting and remapping aid before updating migration rules.