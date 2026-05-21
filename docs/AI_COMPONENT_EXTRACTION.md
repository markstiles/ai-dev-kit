# AI Component Extraction Guide

This guide explains how to use the `extract-page-components` skill to analyze an existing website and produce a structured JSON synopsis of its UI components. The synopsis can then be fed into the `jira-ticket-developer` → `xmc-component` pipeline to generate actual VXA component code.

This tool is designed for situations where you have a client's live site (or any reference site) and need to understand its component structure before building Sitecore-compatible VXA components.

---

## Table of Contents

1. [Overview](#overview)
2. [Prerequisites](#prerequisites)
3. [Workflow: Extracting Components from a Page](#workflow-extracting-components-from-a-page)
4. [What Gets Generated](#what-gets-generated)
5. [The `extract-page-components` Skill](#the-extract-page-components-skill)
6. [Using the Synopsis for Development](#using-the-synopsis-for-development)
7. [Tips & Troubleshooting](#tips--troubleshooting)

---

## Overview

The extraction skill analyzes a live page and outputs a JSON synopsis:

```
Live website URL
      ↓
extract-page-components
  • Screenshots the page at 4 viewport widths
  • Identifies visual sections (hero, nav, cards, footer, etc.)
  • Discovers design tokens (colors, spacing, typography)
  • Matches sections to existing VXA components
  • Infers Sitecore field types and rendering params
      ↓
JSON synopsis file (.solution/projects/page-extract-{domain}-{path}.json)
  • Design tokens discovered
  • Per-component specs (fields, params, behavior, styles)
  • Asset map (downloaded images/icons)
      ↓
jira-ticket-developer → xmc-component (generates actual code)
```

The synopsis captures everything needed to build the components — fields, tokens, responsive behavior, hover states — without generating component code directly. This keeps the extraction concern (analysis) separate from the build concern (code generation via `xmc-component`).

---

## Prerequisites

- **Claude Code** or **VS Code with GitHub Copilot** running in this repository
- **Python 3** with `playwright` installed (`pip3 install playwright && python3 -m playwright install chromium`)

---

## Workflow: Extracting Components from a Page

### Step 1 — Start a session in this repo

Open the agent at the repository root. No additional setup is needed — the skills are loaded automatically.

### Step 2 — Give the agent the URL

Just say something like:

> "Extract components from https://example-client-site.com"

or

> "Analyze this page: https://example.com/about"

The agent will:
1. Screenshot the page at mobile (375px), tablet (768px), laptop (1280px), and desktop (1440px)
2. Identify the major visual sections
3. Discover the site's color palette, spacing scale, and typography
4. Match each section to an existing VXA component where possible
5. Infer Sitecore field types and rendering params for each component
6. Show you a list to confirm

### Step 3 — Review the component list

The agent will present something like:

```
Found 5 components on https://example.com:

  ✅ site-header   — NEW — 1280×80px   — vxaBase: VxaGlobalHeader
  ✅ hero-banner   — NEW — 1280×600px  — vxaBase: VxaHero
  ✅ services-grid — NEW — 1280×500px  — vxaBase: VxaMultiPromo (3-col)
  ✅ faq-section   — NEW — 1280×400px  — vxaBase: VxaAccordion
  ⏭️  site-footer  — SKIP — already exists

Token map: 5 semantic tokens identified
Font: Inter

Reply "go" to write the synopsis, or adjust the list.
```

You can:
- Reply **"go"** to confirm
- Remove items you don't need
- Rename components
- Ask to skip or combine sections

### Step 4 — Synopsis is written

The JSON synopsis file is written to `.solution/projects/page-extract-{domain}-{path-slug}.json`. This file contains all extracted data for each component.

---

## What Gets Generated

The synopsis JSON contains:

| Section | Contents |
|---|---|
| `designTokens` | Discovered color tokens mapped to VXA semantic names, typography (font family, source), spacing scale, border radius |
| `components[]` | Per-component specs: name, dimensions, VXA base match, Sitecore fields, rendering params, Tailwind diff, hover states, React behavior pattern, screenshots |
| `assets` | Map of downloaded images/icons and their local paths |

No component code is generated. The synopsis is the deliverable.

---

## The `extract-page-components` Skill

### What it does

Under the hood, this skill runs a series of Python scripts bundled in `.github/skills/extract-page-components/scripts/`:

| Script | What it does |
|---|---|
| `playwright_extract.py` | Screenshots the page and captures computed CSS styles at 4 widths |
| `discover_tokens.py` | Clusters computed colors/sizes into semantic design tokens (primary, background, etc.) |
| `diff_viewports.py` | Compares computed styles across breakpoints to generate responsive Tailwind classes |
| `playwright_hover_states.py` | Detects hover/focus CSS changes on interactive elements |
| `screenshot_component.py` | Crops the desktop screenshot to isolate each component region |

### When to use it

- You have a reference site (client's current site, design prototype, competitor) and want to understand its component structure before building VXA components
- You're onboarding a new project and want to quickly catalog the major page sections
- You want to extract component specs from one or more URLs to feed into the development pipeline

### Handling JavaScript-rendered pages

Some sites are built as SPAs and won't render fully in a headless browser. If the agent reports that screenshots show a loading state, it will ask you to manually paste the page HTML:

1. Open the URL in Chrome
2. Let the page fully load and scroll to the bottom
3. Open DevTools → right-click `<body>` → **Copy → Copy outerHTML**
4. Paste it in

The agent writes this to `/tmp/page_extract/page_html.html` and continues normally.

---

## Using the Synopsis for Development

After extraction, use the synopsis as input for the `jira-ticket-developer` → `xmc-component` pipeline to generate actual component code:

1. **Create Jira tickets** — Use the synopsis to create tickets for each component with fields, params, and acceptance criteria
2. **Run `jira-ticket-developer`** — Feed each ticket key to the agent; it will classify as `component` and dispatch to `xmc-component`
3. **`xmc-component` generates code** — Creates Sitecore items (rendering, datasource template) and all Next.js files (props, main, variant, mock, story)
4. **Review in Storybook** — `npm run storybook` from `headapps/nextjs-content-sdk`, then check under the VXA section

The synopsis data (tailwindDiff, hoverStates, tokenMap, sitecoreFields) can be used as input variables for the `xmc-component` skill to inform the visual implementation.

---

## Tips & Troubleshooting

### The screenshots look blank or cut off

The site may require scrolling before all content loads. Try pasting the full page HTML manually (see [Handling JavaScript-rendered pages](#handling-javascript-rendered-pages)).

### Colors don't match the source site

The agent maps colors to VXA semantic tokens based on frequency and context. If a color is misclassified (e.g. a brand accent color gets mapped to `--vxa-color-muted`), tell the agent:

> "The orange color `#E85D26` should be `--vxa-color-primary`, not muted"

It will update the token map before continuing.

### Running extraction on multiple pages

You can run `extract-page-components` multiple times on different pages of the same site. The agent tracks which component directories already exist and skips them automatically, so you won't get duplicates.

> "Now extract from https://example.com/services — same site, add any new components"
