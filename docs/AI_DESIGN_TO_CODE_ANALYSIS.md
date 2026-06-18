# Design-to-Code Workflow Analysis

Comparison of VXA's Figma-to-code pipeline against Monday.com's approach described in [How We Use AI to Turn Figma Designs into Production Code](https://engineering.monday.com/how-we-use-ai-to-turn-figma-designs-into-production-code/) (Feb 2026).

---

## Table of Contents

1. [Monday.com's Architecture Summary](#mondaycoms-architecture-summary)
2. [Architecture Comparison](#architecture-comparison)
3. [Knowledge Delivery Mechanisms](#knowledge-delivery-mechanisms)
4. [Where Instructions Fit in the Pipeline](#where-instructions-fit-in-the-pipeline)
5. [What VXA Does Well](#what-vxa-does-well)
6. [Where Monday's Approach Has an Edge](#where-mondays-approach-has-an-edge)
7. [Impact vs Effort Optimization Matrix](#impact-vs-effort-optimization-matrix)
8. [Recommended Implementation Sequence](#recommended-implementation-sequence)

---

## Monday.com's Architecture Summary

### The Problem They Solved

Naïve code generation from Figma (paste link → LLM writes code) produced output that:
- Didn't use design system components
- Hard-coded colors instead of tokens
- Overrode typography defaults
- Wrote manual CSS where it shouldn't exist
- Had no understanding of accessibility requirements

The code "looked fine" visually but was a system-level mess requiring full developer refactoring.

### Their Solution: Three Layers

1. **Design System MCP** — Exposes components, valid props, tokens, accessibility rules, and usage examples as structured tool calls. Derived from real sources of truth (component code, TypeScript types, config files, token definitions). No parallel system to maintain.

2. **Agentic Workflow (LangGraph)** — 11 discrete nodes, each with a single responsibility:
   - Figma data fetch
   - Translation/i18n detection (text nodes → localization keys)
   - Layout analysis (spacing/positioning → flex/grid inference)
   - Token resolution (raw design values → semantic tokens via MCP)
   - Component identification (design system vs custom elements)
   - Event/analytics fetching (optional, from Monday.com boards)
   - Usage example retrieval
   - Accessibility guideline retrieval
   - Implementation planning
   - Context aggregation

   Several nodes run in parallel to reduce latency.

3. **Context-Only Output** — The agent returns a structured context object, NOT code. The IDE's LLM generates code per-repository using that context + repo conventions. This keeps code ownership with the team.

### Key Design Decisions

- **MCP over prompts**: Deterministic tool calls > hoping the LLM remembers context from a big prompt
- **Graph over monolith**: Each node is inspectable, testable, and replaceable independently
- **Context over code**: Supports hundreds of microfrontends with different React/design system versions
- **Sources of truth**: All MCP data derived from real code/types/configs, not maintained separately

---

## Architecture Comparison

| Dimension | Monday.com | VXA (current) |
|---|---|---|
| Design system knowledge | **Custom MCP** — exposes components, valid props, tokens, a11y rules as structured tool calls | **36 instruction files** across 8 categories + `components.instructions.md` CVA catalog + skill-embedded rules |
| Workflow engine | **LangGraph** — 11 discrete nodes, some parallel | **Skill chain** — sequential steps in `figma-implement-design` (Steps 1-9) |
| Output | **Structured context** (not code) — IDE LLM generates code per-repo | **Direct code** — skill writes the component files via 11 per-file-type instruction templates |
| Token resolution | Dedicated **token fetcher node** — deterministic mapping | **Token Sync Gate** (Step 5.5) — inline check during implementation + instruction file tables loaded into context |
| Component matching | Dedicated **component identification node** — design system vs custom | `components.instructions.md` loaded as context — LLM-inferred matching |
| Localization | Dedicated **translation detector** scans text nodes → i18n keys | Implicit — Sitecore `<Text>` / `<RichText>` fields handle editability |
| Accessibility | Baked into context generation — a11y rules returned with every component | `accessibility.instructions.md` loaded as context; `automated-component-testing` runs WCAG audit post-generation |
| Parallelism | Several nodes run in parallel (layout + tokens + translations) | Sequential — Steps 1→9 run one at a time |
| Multi-brand theming | Not mentioned | Full support — `brand-a`, `brand-a-dark`, `brand-b`, `brand-b-dark` theme modes |
| CMS integration | N/A (Monday.com product) | 7 `xmc-*.instructions.md` files — renderings, pages, enumerations, CLI |
| File structure enforcement | Not described (single codebase convention) | **11 `nextjs-file-*.instructions.md` files** — one per file type with exact templates |

---

## Knowledge Delivery Mechanisms

| Concern | Monday.com | VXA |
|---|---|---|
| **Component catalog** (what exists, valid props, variants) | MCP tool call → structured JSON response | `components.instructions.md` (CVA patterns, primitive catalog, composition rules) + `component-map.ts` |
| **Token values** (colors, spacing, typography, radii) | MCP tool call → structured token data | `colors.instructions.md`, `spacing.instructions.md`, `typography.instructions.md` — all auto-generated from Figma via `design-system-sync` pipeline |
| **Token usage rules** (which classes to use, forbidden patterns) | Embedded in MCP response hints | `components.instructions.md` (Tokenized Styling section + Forbidden patterns list) + `tailwind.instructions.md` (CSS architecture) |
| **Component file structure** (how to generate each file) | Not described (single codebase convention) | **11 `nextjs-file-*.instructions.md` files** — one per file type: props, variant, mock, story, hooks, utilities, dictionary, main component, GraphQL variants |
| **Accessibility rules** | Baked into MCP context response | `accessibility.instructions.md` (WCAG reference) + `accessibility-performance.md` (VXA-specific ARIA patterns) + rules inline in `components.instructions.md` |
| **CMS/content system** | Not applicable | **7 `xmc-*.instructions.md` files** — renderings, pages, enumerations, CLI commands |
| **How knowledge is delivered** | **On-demand tool calls** — LLM queries the MCP, gets structured data back | **Selective context loading** — `applyTo` patterns + skill routing decides which files get loaded into LLM context |
| **When knowledge is loaded** | Per-query (only what the tool returns) | Per-task (matched files injected into prompt, plus skills explicitly `read_file` additional instructions) |

---

## Where Instructions Fit in the Pipeline

```
                    Monday.com                           VXA
                    ──────────                           ───
                                                         
Figma input         get_design_context                   get_design_context
     │                    │                                    │
     ▼                    ▼                                    ▼
Token resolution    MCP tool: resolve_token()             Step 5.5 Token Sync Gate
                                                          + colors/spacing/typography.instructions.md
     │                    │                                    │
     ▼                    ▼                                    ▼
Component matching  MCP tool: find_component()            components.instructions.md (CVA catalog,
                    → returns props, variants,             primitive list, composition rules)
                      usage examples                       + figma-implement-design Step 5 rules
     │                    │                                    │
     ▼                    ▼                                    ▼
Layout analysis     Dedicated LangGraph node              Inline in figma-implement-design Step 5
                                                          + tailwind.instructions.md (architecture)
     │                    │                                    │
     ▼                    ▼                                    ▼
A11y rules          MCP tool: get_a11y_guidelines()       accessibility.instructions.md
                    → ARIA, keyboard, focus rules          + components.instructions.md § Accessibility
     │                    │                                    │
     ▼                    ▼                                    ▼
File generation     IDE LLM generates code                xmc-component skill loads 11 per-file
                    using structured context               instruction files → generates each file
                                                          following exact templates
     │                    │                                    │
     ▼                    ▼                                    ▼
CMS integration     N/A                                   xmc-renderings.instructions.md
                                                          xmc-pages.instructions.md
                                                          xmc-enumerations.instructions.md
```

---

## What VXA Does Well

### Better than Monday's described approach:

1. **Per-file granularity** — 11 file-type instructions mean the LLM gets exact templates for props, mocks, stories, variants, etc. Monday returns a single context blob and hopes the IDE LLM formats it right.

2. **Forbidden patterns** — `components.instructions.md` has an explicit deny-list (raw hex, arbitrary spacing, `@sitecore-jss/*` imports, re-implementing primitives). Monday's MCP may hint at correct usage but doesn't enumerate anti-patterns.

3. **CMS architecture knowledge** — The `xmc-*.instructions.md` files encode Sitecore-specific knowledge (rendering groups, datasource templates, placeholder settings) that has no equivalent in Monday's system.

4. **Token extraction pipeline** — The 5-path cascade in `figma-developer` (Plugin API → Token Reference page → node-level `get_variable_defs` → `get_design_context` → manual JSON export) is more robust than what Monday describes. They don't discuss handling partial extractions or incremental token sync.

5. **Design system orchestrator** — The `design-system-sync` Ralph loop with state-file-driven phase progression is more sophisticated than Monday's single-pass agent.

6. **Multi-brand support** — VXA handles `brand-a`, `brand-a-dark`, `brand-b`, `brand-b-dark` theme modes with runtime switching via CSS class selectors. Monday doesn't mention multi-brand theming.

7. **Automated visual regression** — The `FigmaDefault` story + `automated-component-testing` pipeline provides screenshot-based validation that Monday doesn't describe having.

8. **Tailwind v4 token architecture** — The three-layer system (`brand-*.css` → `inline.css` → Tailwind utilities) is a clean separation that enables theme switching without component changes.

---

## Where Monday's Approach Has an Edge

1. **Queryability** — Monday's MCP returns only what's needed for the current component. VXA loads full instruction files into context even when only a subset is relevant. As the token tables grow (the color table alone is ~200 rows × 4 modes), this pressures the context window.

2. **Determinism** — `resolve_token("#dc2626")` → `"color-primary"` is a deterministic lookup. VXA relies on the LLM reading the color table and matching — which works, but can fail silently on edge cases.

3. **Inspectability** — Monday's intermediate context object is a reviewable artifact. VXA's instruction files are visible, but what the LLM *actually synthesizes* from them is opaque — you only see the final code.

4. **Parallelism** — Monday runs layout analysis, token fetching, and translation detection concurrently. VXA's skill steps are sequential.

5. **Separation of concerns** — Monday's 11 nodes each have a single responsibility. VXA's Step 5 (Translate to VXA Conventions) handles token mapping, component matching, layout decisions, and accessibility all in one pass.

6. **Plan vs code** — By returning context instead of code, Monday enables the same agent to serve hundreds of different codebases. VXA's direct code generation is tightly coupled to VXA conventions (which is fine for a single accelerator, but limits reuse).

---

## Impact vs Effort Optimization Matrix

### High Impact / Low Effort (do first)

| # | Optimization | Why it matters | What exists today | Change |
|---|---|---|---|---|
| 1 | **Parallelize Steps 4 + 5.5 + component identification** | Cuts wall-clock time per component by ~30-40% | Steps run sequentially in `figma-implement-design` | Restructure skill steps so asset download, token verification, and component matching fire concurrently after `get_design_context` returns |
| 2 | **Emit a structured plan JSON before code generation** | Makes failures inspectable — you can see *what the LLM decided* before seeing the code it wrote. Enables plan review, caching, and re-generation without re-fetching Figma | Nothing — analysis and generation are fused in Step 5 | Add a Step 5a that outputs a JSON (component map, token assignments, layout strategy, a11y requirements) and a Step 5b that consumes it |
| 3 | **Embed a11y requirements before generation** | Catches ARIA/keyboard/focus issues at write time, not in post-hoc testing | `accessibility.instructions.md` loaded as context; testing runs after | In the plan JSON (#2), include required ARIA attributes and keyboard behaviors resolved from component type. The 11 file-type instructions already govern structure — this adds a11y to the plan rather than hoping the LLM remembers |
| 4 | **Deterministic component name matching** | Eliminates guesswork: "Is this Figma node a VXA primitive or custom?" | LLM reads `components.instructions.md` and infers | Parse Figma component names from `get_design_context`, compare against `component-map.ts` keys and `ui/` folder names. Output explicit mapping before generation. Could be a simple JS function in the CLI |

### High Impact / Medium Effort

| # | Optimization | Why it matters | What exists today | Change |
|---|---|---|---|---|
| 5 | **`vxa tokens resolve` CLI command** | Deterministic lookup: raw value → semantic token name. No LLM guesswork on 200+ token rows | Token tables in `colors/spacing/typography.instructions.md` (loaded as flat markdown into context) | Parse the auto-generated instruction files (or `brand-*.css` directly) into a searchable index. CLI takes an OKLCH/rem/px value and returns the closest token name + Tailwind class |
| 6 | **`vxa components match` CLI command** | Deterministic lookup: Figma component key → VXA primitive + valid props/variants | `components.instructions.md` CVA catalog + `component-map.ts` | Index the CVA definitions and Figma Code Connect mappings. CLI takes a Figma component name and returns the VXA equivalent with its variant options |
| 7 | **Context-selective token loading** | Reduce context window pressure as token tables grow (color table alone is ~200 rows × 4 modes) | Full instruction files injected via `applyTo: "**"` | For the implementation skill, replace full token table injection with a "relevant tokens" subset — either via CLI query (#5) or by filtering to only tokens the Figma node actually binds |

### Medium Impact / Low Effort

| # | Optimization | Why it matters | What exists today | Change |
|---|---|---|---|---|
| 8 | **Post-generation forbidden pattern lint** | Catches instruction violations deterministically (raw hex, arbitrary spacing, wrong imports) even if the LLM ignores the instruction file | `components.instructions.md` § Forbidden patterns (advisory) | A grep/regex pass after code gen that flags violations from the deny-list. Could run in the same step as the existing validation checklist (Step 7) |
| 9 | **Cache `get_design_context` responses** | Re-generation from the plan (#2) doesn't require re-fetching Figma. Also helps when the same node is used across token sync + implementation | No caching — every skill invocation re-fetches | Write response to `.solution/figma-cache/{fileKey}-{nodeId}.json` with a TTL. Skills check cache first |
| 10 | **Log which instructions were loaded** | Observability — when output is wrong, you can see if the relevant instruction was even in context | No logging of instruction loading | Add a diagnostic line to skill output: "Loaded: components.instructions.md, nextjs-file-variant.instructions.md, accessibility.instructions.md" |

### Medium Impact / Medium Effort

| # | Optimization | Why it matters | What exists today | Change |
|---|---|---|---|---|
| 11 | **Dictionary/i18n detection step** | Identifies which text nodes should be Sitecore dictionary keys vs editable fields. Monday has a "translation detector" node | Implicit — developer decides based on field type in Jira ticket | Scan Figma text nodes; static labels (buttons, nav items, form labels) get flagged for dictionary extraction. Feed into plan JSON |
| 12 | **Design system MCP (full)** | Makes all instruction knowledge queryable on-demand instead of pre-loaded. Scales to any number of tokens/components without context pressure | Instruction files + CLI commands (partial, if #5/#6 built) | Wrap the CLI commands in an MCP server so the LLM can call them as tools. This is Monday's core architecture — but for VXA it's evolutionary (build CLI first, then expose as MCP) |
| 13 | **Layout inference node** | Deterministic flex/grid/container detection from Figma auto-layout properties | Inline in Step 5 (LLM infers from design context) | Dedicated analysis step that reads auto-layout direction, wrap, spacing, min/max widths from design context and outputs explicit layout strategy (flex vs grid, breakpoint column counts, container query config) |

### Low Impact / Low Effort (nice-to-have)

| # | Optimization | Why it matters | What exists today | Change |
|---|---|---|---|---|
| 14 | **"Nearest token" suggestions in lint output** | When a violation is caught (#8), suggest the correct token rather than just flagging | Nothing | Pair the lint pass with the token index (#5) — violation `bg-[#dc2626]` → "Did you mean `bg-primary`?" |
| 15 | **Instruction file versioning in plan JSON** | Track which version of the instructions produced a given component | No versioning | Include `generatedDate` from instruction frontmatter in the plan JSON. Helps diagnose stale output |

---

## Recommended Implementation Sequence

```
Phase 1 (immediate, no new infrastructure):
  #2 Structured plan JSON
  #3 Embed a11y in plan
  #1 Parallelize steps
  #4 Deterministic component matching

Phase 2 (CLI extensions, enables everything else):
  #5 vxa tokens resolve
  #6 vxa components match
  #7 Context-selective token loading
  #8 Post-generation lint

Phase 3 (full architecture convergence):
  #9  Cache design context
  #11 Dictionary/i18n detection
  #13 Layout inference node
  #12 Design system MCP server
```

**Phase 1** gives you the inspectable plan artifact, parallelism, and deterministic matching — all achievable by restructuring the existing `figma-implement-design` skill without new infrastructure.

**Phase 2** makes the instruction knowledge deterministically queryable via CLI commands, reducing reliance on the LLM correctly parsing markdown tables. These commands also serve as the foundation for Phase 3.

**Phase 3** converges toward Monday's architecture where the design system is a tool the LLM can query rather than a document it has to read. The MCP server (#12) wraps the CLI commands from Phase 2, making this an evolutionary path rather than a rewrite.

---

## Key Takeaway

> The biggest architectural insight from Monday's approach is the **analysis → structured context → code generation** separation. VXA's instruction files are the knowledge base (equivalent to Monday's MCP data), but they're consumed passively (loaded into context) rather than actively (queried on-demand). Making that knowledge queryable — first via CLI, then optionally via MCP — closes the gap while preserving everything the instruction system already does well.

---

*Generated: 2026-05-30*
*Source: Session analysis comparing Monday.com engineering blog post against VXA workflow*
