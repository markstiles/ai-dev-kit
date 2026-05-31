# Jira Ticket Developer Guide

This guide explains how to use the `jira-ticket-developer` skill — the ticket-level coordinator that takes a Jira ticket from lookup through classification, variable gathering, and dispatching to the appropriate build skills.

**Skill file:** `.github/skills/jira-ticket-developer/SKILL.md`

---

## Table of Contents

1. [What It Does](#what-it-does)
2. [When to Use It](#when-to-use-it)
3. [How to Trigger It](#how-to-trigger-it)
4. [Ticket Workflow](#ticket-workflow)
5. [Building a Component from a Jira Ticket](#building-a-component-from-a-jira-ticket)
6. [Figma Integration](#figma-integration)
7. [Accessibility and Performance](#accessibility-and-performance)
8. [What Gets Generated](#what-gets-generated)
9. [VXA Rules It Enforces](#vxa-rules-it-enforces)
10. [Skills Dispatched](#skills-dispatched)

---

## What It Does

The `jira-ticket-developer` skill coordinates the full development lifecycle for a single Jira ticket:

- Fetches the ticket from Jira and parses its data tables
- Classifies the ticket type (component, page, enumeration, or other)
- Gathers all variables (fields, variants, containers, dependencies)
- Detects external dependencies (Figma URLs, Confluence links)
- Dispatches to the correct build skill (`xmc-component`, `xmc-page`, `xmc-enumeration`)
- Routes to `figma-developer` when the ticket has a Figma URL

It is the primary skill called by the `@Development` agent for all three work scopes (single ticket, multiple tickets, Project Management).

---

## When to Use It

Use this skill when you need to:

- Build Sitecore items + Next.js code from a Jira ticket
- Process a ticket that includes a Figma design link
- Build a component, page template, or enumeration from a Jira feature ticket
- Resolve ticket dependencies (mapping links to other tickets)

---

## How to Trigger It

Provide a Jira ticket key. The `@Development` agent dispatches to this skill automatically.

**Examples:**

```
Work on ticket PROJ-123

Build DRXMC-42

Build DRXMC-42 DRXMC-45 DRXMC-109
```

Or when using a Project Management file:

```
Build the next component from the Project Management
```

---

## Ticket Workflow

### Step 1 — Fetch ticket

The skill uses the Jira MCP `getJiraIssue` tool to retrieve the full ticket, then parses the description for data tables, fields, variants, containers, and mapping links.

### Step 2 — Classify ticket type

| Classification | Indicators |
|---|---|
| **component** | Has a data table with component fields; mentions "rendering", "component", "module" |
| **page** | Has a data table with page-level fields (metadata, navigation, taxonomy); mentions "page type", "page template" |
| **enumeration** | Defines a list of values for a dropdown, droplink, or multi-select; mentions "enum", "taxonomy" |
| **other** | Does not match above — user notified and asked for guidance |

### Step 3 — Gather variables

| Ticket section | What gets extracted |
|---|---|
| Data table (Fields column) | Sitecore field names → mapped to field types |
| Data table (Required column) | Whether to show NoDataFallback or hide when empty |
| Authoring Considerations | Variant names, rendering params, color scheme options, containers, icon |
| Figma URL | Node to implement — triggers `figma-developer` skill |
| Acceptance Criteria | Accessibility, responsive, and behavior requirements |
| Mapping links | Related tickets for enumeration values or additional context |

### Step 4 — Detect external dependencies

- **Figma URL found** → Figma MCP tested on-demand, then `figma-developer` invoked
- **Confluence links found** → Confluence MCP used to retrieve additional requirements

### Step 5 — Dispatch to build skill

Based on classification: `xmc-component`, `xmc-page`, or `xmc-enumeration`.

### Step 6 — Integrate Figma output (if applicable)

If `figma-developer` returned visual code, it's merged with the Sitecore item structure — props, mocks, and stories are aligned between the data model and the visual design.

---

## Building a Component from a Jira Ticket

**How to start:**

```
Work on ticket PROJ-123
```

**What happens:**

1. Fetches the Jira ticket and parses its data table (field names, types, required status)
2. Reads "Authoring Considerations" for variant names and rendering params
3. Maps field names to Sitecore field types (`Field<string>`, `ImageField`, `LinkField`, etc.)
4. If a Figma URL is present, dispatches to `figma-developer` for the visual spec
5. Dispatches to `xmc-component` for Sitecore item creation (rendering, datasource template)
6. Generates all VXA component files following the three-part props pattern
7. Registers in `component-map.ts`

---

## Figma Integration

When a ticket contains a Figma URL:

1. The Figma MCP connection is tested on-demand (not during initial preflight)
2. If the connection fails, the user is notified and assisted with getting it working
3. Once connected, the `figma-developer` skill handles the visual implementation
4. The resulting code is integrated with the Sitecore data model from the ticket

This means you don't need to choose between "Jira work" and "Figma work" — they flow together naturally when a ticket has both.

---

## Accessibility and Performance

The skill enforces accessibility and performance standards on every component it builds. Issues are flagged during the build process.

**Blocking issues** (component not marked complete until fixed):
- Images missing `alt` text
- Buttons or links without accessible names
- Skipped heading levels
- Color as the only way to convey a state
- Form inputs without labels
- Focus not visible on keyboard navigation

**Warnings** (flagged, user decides):
- Accordion toggle missing `aria-expanded`
- Auto-playing content without a pause control
- Low color contrast (below 4.5:1 for normal text)
- `transition-all` used (affects reduced-motion users and performance)
- Heavy components not using dynamic imports

For a dedicated accessibility audit, use the on-demand audit capability in the `@Development` agent.

---

## What Gets Generated

For component tickets, five files are created in `headapps/nextjs-content-sdk/src/components/vxa/{component-name}/`:

| File | Purpose |
|---|---|
| `{Name}.props.ts` | TypeScript interfaces — Sitecore field types and rendering params |
| `{Name}.tsx` | Main export — reads `isPageEditing` from Sitecore and routes to variants |
| `variants/{Name}Default.tsx` | All visual JSX and Tailwind classes live here |
| `{Name}.mock.tsx` | Realistic mock data for Storybook and tests |
| `{Name}.stories.tsx` | Storybook story — default variant plus any color scheme variants |

Plus `src/lib/component-map.ts` is updated to register the component.

Sitecore items are created via the Authoring CLI and serialized with `dotnet sitecore ser pull`.

For page and enumeration tickets, the corresponding Sitecore items are created and serialized (see `xmc-page` and `xmc-enumeration` skill docs).

---

## VXA Rules It Enforces

These non-negotiables apply to everything generated:

**Typography** — use the project's typography classes from `typography.instructions.md`. Never generic Tailwind text sizing.

**Structure** — `@container` on all section root elements. `rounded-default` for border radii. `max-w-480` / `max-w-300` for width constraints.

**Color schemes** — `getColorClassNamesCva(colorScheme)` for themed sections, never manually composing color token class pairs.

**Sitecore field rendering** — `<Text>`, `<RichText>`, `<SitecoreImage>`, `<ButtonBase>` from the Content SDK. Never plain `<img>` or hardcoded text strings.

**Edit mode awareness** — Optional fields are gated: `{(!!fields.title?.value || isPageEditing) && ...}`. Always show a `<NoDataFallback>` when `fields` is undefined.

**Import source** — All Sitecore imports from `@sitecore-content-sdk/nextjs`. The old `@sitecore-jss/*` packages don't exist in this project.

**No arbitrary values** — When a VXA token exists for a color, spacing, or radius value, use it. Arbitrary values (`text-[24px]`, `max-w-[800px]`) are a last resort.

---

## Skills Dispatched

The `jira-ticket-developer` coordinates these skills based on ticket type:

| Skill | Trigger |
|---|---|
| `xmc-component` | Ticket classified as `component` — Sitecore renderings, datasource templates, Next.js files |
| `xmc-page` | Ticket classified as `page` — page templates, placeholder settings, branch templates |
| `xmc-enumeration` | Ticket classified as `enumeration` — enum/taxonomy folders and value items |
| `figma-developer` | Ticket contains a Figma URL — visual implementation from Figma design (returns visual code only; `xmc-component` handles file generation) |
