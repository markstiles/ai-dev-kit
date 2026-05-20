---
name: extract-page-components
description: "Use when: extracting UI components from a website URL, analyzing a page to decompose it into VXA React components for Sitecore XM Cloud, running component detection on a public URL, continuing to add components from another page of the same site, or when the user says 'extract components from', 'analyze this page', 'scrape components from', 'add components from [url]'. Project must be the Velir XM Cloud Accelerator. Outputs a JSON synopsis file — does NOT generate component code directly."
---

# Extract Page Components

Uses Playwright to fetch a public URL at 4 viewport widths, discovers design tokens from computed styles, matches sections to existing VXA components, and outputs a **JSON synopsis file** describing everything found. The synopsis can then be used as input for the `jira-ticket-developer` → `xmc-component` pipeline to generate actual component code.

**Bundled scripts live in `scripts/` next to this SKILL.md.** Resolve the skill directory from the path of this file. Run scripts with `python3`.

Execute every step autonomously. Do not describe — run tools, analyze, output.

---

## Pre-flight

### Confirm project structure

Check that `headapps/nextjs-content-sdk/src/components/vxa/` exists. If not found, stop:
> "VXA component directory not found. Is this the Velir XM Cloud Accelerator project?"

Set these fixed values:
- `OUTPUT_DIR` = `headapps/nextjs-content-sdk/src`
- `NAMESPACE` = `vxa`

### Load existing components

Glob `headapps/nextjs-content-sdk/src/components/vxa/*/` to get the list of existing component directory names. Record as `EXISTING_COMPONENT_DIRS` — used for deduplication in Step 4.

Also read `headapps/nextjs-content-sdk/src/lib/component-map.ts` to understand which components are already registered.

### Load VXA instruction context

Read `.github/instructions/component-files/nextjs-guidelines.instructions.md` to understand VXA component conventions. This informs how components are structured and what CSS patterns to apply during build.

### Get URL and depth

Use URL from user message, or ask. Record as `TARGET_URL`.

If depth not specified, default to **top-level** (major sections: Hero, Nav, Footer). Ask only if ambiguous.

---

## Step 1 — Playwright extraction at 4 viewports

Install Playwright if needed:
```bash
pip3 install playwright -q && python3 -m playwright install chromium -q
```

Find the skill directory (the directory containing this SKILL.md). Run:
```bash
python3 {SKILL_DIR}/scripts/playwright_extract.py "{TARGET_URL}" /tmp/page_extract
```

This produces in `/tmp/page_extract/`:
- `page_html.html` — full DOM captured at 1440px (true desktop, nav/layout fully expanded)
- `screenshot_mobile.png` — 375px
- `screenshot_tablet.png` — 768px
- `screenshot_laptop.png` — 1280px (catches sites with large breakpoints like 1280–1339px)
- `screenshot_desktop.png` — 1440px (primary visual reference for component building)
- `computed_mobile.json`, `computed_tablet.json`, `computed_laptop.json`, `computed_desktop.json`
- `component_regions.json` — candidate component bounding rects and selectors

**Use `screenshot_desktop.png` (1440px) as the primary visual reference.** Use `screenshot_laptop.png` when debugging nav or layout that breaks between 1280–1440px.

**If the script fails or screenshots show only a loading state (SPA):**
> "This page is JS-rendered. Open {TARGET_URL} in Chrome, scroll to the bottom, right-click → Inspect → right-click `<body>` → Copy outerHTML, and paste it here."
If pasted, write it to `/tmp/page_extract/page_html.html` and continue.

---

## Step 2 — Design Token Discovery

This step turns raw computed styles into a semantic VXA token map that all components will share. Run before downloading assets or building anything.

```bash
python3 {SKILL_DIR}/scripts/discover_tokens.py \
  /tmp/page_extract/computed_desktop.json \
  /tmp/page_extract/token_map.json \
  /tmp/page_extract/computed_mobile.json \
  /tmp/page_extract/computed_tablet.json \
  /tmp/page_extract/computed_laptop.json
```

Read `/tmp/page_extract/token_map.json`. Review the output critically by cross-referencing the desktop screenshot. The goal is to map site colors to VXA semantic token names (`--vxa-color-*`):

- The most common very-light color is almost certainly `--vxa-color-background`
- The most common dark color on text is `--vxa-color-foreground`
- The dominant saturated brand color on buttons/links is `--vxa-color-primary`
- Neutral mid-tones on cards/sections are `--vxa-color-secondary` or `--vxa-color-muted`
- Thin lines between elements are `--vxa-color-border`

**Correct any misclassifications** by editing `token_map.json` directly. Add a `"verified": true` field to colors you've confirmed visually.

**Spacing:** If `uses_tailwind_scale` is true, standard Tailwind spacing classes work. If false, note the custom values for use in the components.

**Typography:** Record the primary font family. Note whether it's a system font or a custom/Google Font — this is relevant for Storybook rendering.

Record the final token map as `TOKEN_MAP` for use in all subsequent steps.

---

## Step 3 — Download assets

```bash
mkdir -p {OUTPUT_DIR}/../public/assets/{NAMESPACE}
```

**Stylesheets** — extract all `<link rel="stylesheet">` hrefs from `page_html.html`, resolve relative URLs to absolute, download up to 15:
```bash
python3 - << 'EOF'
import re, subprocess, urllib.parse
html = open('/tmp/page_extract/page_html.html').read()
base = "{TARGET_URL}"
parsed = urllib.parse.urlparse(base)
base_domain = f"{parsed.scheme}://{parsed.netloc}"
hrefs = re.findall(r'<link[^>]+rel=["\']stylesheet["\'][^>]+href=["\']([^"\']+)["\']', html)
hrefs += re.findall(r'<link[^>]+href=["\']([^"\']+)["\'][^>]+rel=["\']stylesheet["\']', html)
resolved = []
for h in hrefs:
    if h.startswith('http'): resolved.append(h)
    elif h.startswith('//'): resolved.append(f"{parsed.scheme}:{h}")
    elif h.startswith('/'): resolved.append(f"{base_domain}{h}")
for i, url in enumerate(resolved[:15]):
    r = subprocess.run(['curl', '-sL', '-A', 'Mozilla/5.0', '--max-time', '10', url, '-o', f'/tmp/page_extract/style_{i}.css'], capture_output=True)
    print(f"{'OK' if r.returncode == 0 else 'FAIL'} {url}")
EOF
cat /tmp/page_extract/style_*.css > /tmp/page_extract/all_styles.css 2>/dev/null || touch /tmp/page_extract/all_styles.css
```

**Images** — extract all `<img src>`, `srcset`, and CSS `background-image` URLs. Download each to `{OUTPUT_DIR}/../public/assets/{NAMESPACE}/`. Build `/tmp/page_extract/asset_map.json` mapping `{ "https://cdn.../img.jpg": "/assets/{NAMESPACE}/img.jpg" }`.

---

## Step 4 — Identify, classify, and crop component regions

Read `/tmp/page_extract/component_regions.json`. Filter out:
- Regions smaller than 200×80px
- Regions whose bounds are fully contained inside a larger region (sub-elements, not top-level components)

For each remaining region, derive a PascalCase name and kebab-case slug from its dominant class:
- `PricingHeroSection` → name: `PricingHero`, kebabName: `pricing-hero`
- `nav.SiteNavigation` → name: `SiteNavigation`, kebabName: `site-navigation`
- `footer.SiteFooter` → name: `SiteFooter`, kebabName: `site-footer`

### VXA component matching

For each region, compare its content model against the existing VXA components in the project. Ask: does this section have the same structure as an existing VXA component that could be extended rather than rebuilt from scratch?

| If the region looks like... | VXA match | Component dir |
|---|---|---|
| Full-width headline + image + CTA button | `VxaHero` | `hero/` |
| Image + body copy + 1–2 buttons | `VxaPromo` | `promo/` |
| Grid of cards with title/desc/link | `VxaMultiPromo` | `multi-promo/` |
| Q&A / FAQ expandable list | `VxaAccordion` | `accordion/` |
| Site header with logo + nav links | `VxaGlobalHeader` | `global-header/` |
| Site footer with link columns | `VxaGlobalFooter` | `global-footer/` |
| Horizontal CTA strip | `CTABanner` | `cta-banner/` |
| Rich editorial / long-form text | `VxaRichText` | `rich-text/` |
| Video + title + description | `VxaVideoPromo` | `video-promo/` |
| Page title / intro header | `VxaPageHeader` | `page-header/` |

Record the match (or `null`) for each region as `vxaBase`.

**Deduplication:** Cross-reference against `EXISTING_COMPONENT_DIRS`. If a directory named `{kebabName}` already exists under `src/components/vxa/`, mark the region as `SKIP`.

Crop a screenshot for each component region from the desktop screenshot:
```bash
python3 {SKILL_DIR}/scripts/screenshot_component.py crop \
  /tmp/page_extract/screenshot_desktop.png \
  {x} {y} {width} {height} \
  /tmp/page_extract/component_{kebabName}.png
```

---

## Step 5 — Per-component analysis

### 5a — Responsive Tailwind v4 diff

Run the diff script using mobile (375), tablet (768), and desktop (1440) computed trees:
```bash
python3 {SKILL_DIR}/scripts/diff_viewports.py \
  /tmp/page_extract/computed_mobile.json \
  /tmp/page_extract/computed_tablet.json \
  /tmp/page_extract/computed_desktop.json \
  /tmp/page_extract/tailwind_diff.json
```

**Breakpoint mapping** (Tailwind v4 standard, VXA uses):
- No prefix → base, mobile-first (375px)
- `md:` → ≥768px (tablet)
- `xl:` → ≥1280px (desktop, captured at 1440px for full layout fidelity)

The `computed_laptop.json` (1280px) is available if you need to inspect behavior at the 1280px breakpoint specifically, but the diff uses the 1440px capture as canonical desktop.

The output maps DOM element paths → `{ classes: [...], inlineStyles: {...} }`. The classes use arbitrary `[value]` syntax — treat this as raw computed data, **not final class names**. The downstream `xmc-component` skill translates these to VXA semantic token classes (e.g. `bg-[#0051ff]` → `bg-primary`) via the token map when generating the component.

For each component, extract the relevant subtree from `tailwind_diff.json` using the component's root selector path as the key prefix.

### 5b — Hover and focus states

Run the two-pass hover extractor once for the whole page (it writes per-component files automatically):

```bash
python3 {SKILL_DIR}/scripts/playwright_hover_states.py \
  "{TARGET_URL}" \
  /tmp/page_extract/page_html.html \
  /tmp/page_extract/component_regions.json \
  /tmp/page_extract
```

**How it works:**

**Pass 1 — Tailwind fast path** (runs first, always):
Scans `page_html.html` for `hover:*`, `focus-visible:*`, `active:*`, `group-hover:*` class prefixes on interactive elements. If the site uses Tailwind, these classes are ground-truth. Outputs `source: "tailwind"`.

**Pass 2 — Playwright devtools capture** (only if Pass 1 finds nothing):
Launches a browser, finds interactive elements, triggers `.hover()`, `.focus()`, and `mousedown` on each. Captures computed style deltas between resting and triggered state. Outputs `source: "devtools"`.

Each component gets `/tmp/page_extract/hover_{kebabName}.json` with:
```json
{
  "source": "tailwind" | "devtools",
  "elements": [
    {
      "tag": "button",
      "states": {
        "hover": ["hover:bg-primary/90", "hover:text-white"],
        "focus_visible": ["focus-visible:ring-2", "focus-visible:ring-ring"]
      }
    }
  ]
}
```

When `source` is `"tailwind"`, pass classes directly. When `source` is `"devtools"`, translate raw computed color/shadow values through TOKEN_MAP before writing VXA Tailwind classes.

### 5c — JS behavior detection

If JS bundles were downloaded, search them for the component's class names. Detect behavior patterns and translate to React:

| Detected pattern | React implementation |
|---|---|
| `requestAnimationFrame` / `countUp` | `useEffect` + `requestAnimationFrame` counter on IntersectionObserver |
| `IntersectionObserver` / `isVisible` | `useRef` + `IntersectionObserver` → `useState(visible)` |
| `carousel` / `currentIndex` / `swipe` | `useState(activeIndex)` + prev/next handlers |
| `accordion` / `isExpanded` / `toggle` | `useState(openId)` + click toggle |
| `tabs` / `activeTab` | `useState(activeTabId)` |
| `marquee` / `translateX.*linear.*infinite` | CSS `@keyframes` — no JS needed |
| `hover` / `mouseenter` only | CSS `hover:` classes — no JS needed |

### 5d — Infer Sitecore field types

For each component, analyze the content in `screenshot_desktop.png` and the DOM structure to infer which pieces of content should be editable in Sitecore:

| Content type | Sitecore field type |
|---|---|
| Short text, headline, label | `Field<string>` |
| Formatted/rich paragraph | `RichTextField` |
| Photo, logo, icon | `ImageField` |
| CTA, nav link, button | `LinkField` |
| Number, metric | `Field<string>` |

Record as `componentSpec.sitecoreFields`. Also identify which behavioral controls (colorScheme, layout orientation, column count) should be rendering params: record as `componentSpec.sitecoreParams`.

---

## Step 6 — Confirm component list

Present the list before writing the synopsis:

```
Found {N} components on {TARGET_URL}:

  ✅ site-header      — NEW — 1280×80px   — vxaBase: VxaGlobalHeader (sticky nav)
  ✅ hero-banner      — NEW — 1280×600px  — vxaBase: VxaHero (centered layout)
  ✅ services-grid    — NEW — 1280×500px  — vxaBase: VxaMultiPromo (3-col cards)
  ✅ faq-section      — NEW — 1280×400px  — vxaBase: VxaAccordion
  ✅ cta-strip        — NEW — 1280×200px  — vxaBase: CTABanner
  ⏭️  site-footer     — SKIP — directory already exists (src/components/vxa/site-footer/)

Token map: 5 VXA semantic tokens (--vxa-color-primary, --vxa-color-background, ...)
Spacing:   Tailwind default 4px scale ✅
Font:      Inter

Reply "go" to write the synopsis, or adjust the list.
```

Wait for confirmation. Record final list as `BUILD_QUEUE`.

---

## Step 7 — Write the synopsis JSON

Write the synopsis file to `.solution/projects/page-extract-{domain}-{path-slug}.json`.

The file captures everything discovered in Steps 1–6 so downstream skills (`jira-ticket-developer` → `xmc-component`) can consume it without re-running extraction.

### Synopsis schema

```json
{
  "$schema": "page-extract-synopsis",
  "version": "1.0.0",
  "sourceUrl": "TARGET_URL",
  "extractedAt": "ISO 8601 timestamp",

  "designTokens": {
    "colors": {
      "tokenName (e.g. --vxa-color-primary)": {
        "value": "hex or oklch value",
        "role": "semantic role description",
        "verified": true
      }
    },
    "typography": {
      "fontFamily": "string",
      "fontSource": "system | google | custom"
    },
    "spacing": {
      "baseUnit": 4,
      "usesTailwindScale": true
    },
    "borderRadius": {
      "baseRadius": "number (px)"
    }
  },

  "components": [
    {
      "name": "PascalCase name",
      "kebabName": "kebab-case slug",
      "title": "Human label",
      "description": "One-sentence description",
      "status": "new | skip",
      "skipReason": "string | null (e.g. 'directory already exists')",
      "dimensions": { "width": 1280, "height": 600 },
      "vxaBase": "Matched VXA component name (e.g. VxaHero) or null",
      "needsClient": false,
      "screenshotPath": "/tmp/page_extract/component_{kebabName}.png",
      "tailwindDiff": { "(subtree from tailwind_diff.json)" : {} },
      "hoverStates": { "(from hover_{kebabName}.json)" : {} },
      "reactBehavior": {
        "pattern": "static | accordion | carousel | tabs | scroll-triggered | marquee",
        "description": "string"
      },
      "sitecoreFields": [
        {
          "name": "title",
          "fieldType": "Single-Line Text | Rich Text | Image | General Link",
          "required": true
        }
      ],
      "sitecoreParams": [
        {
          "name": "colorScheme",
          "type": "enum",
          "values": ["default", "primary", "dark"]
        }
      ],
      "assetPaths": ["/assets/vxa/img.jpg"]
    }
  ],

  "assets": {
    "map": { "https://cdn.../img.jpg": "/assets/vxa/img.jpg" },
    "downloadDir": "headapps/nextjs-content-sdk/public/assets/vxa"
  }
}
```

For each component in `BUILD_QUEUE` (status `new`), populate all fields from the data gathered in Steps 4–5. For skipped components, set `status: "skip"` with `skipReason`.

**Do NOT generate component code.** The synopsis is the deliverable of this skill.

---

## Final report

```
✅ Extracted {N} components from {TARGET_URL}

Synopsis written to: .solution/projects/page-extract-{domain}-{path-slug}.json

Design tokens discovered:
  Colors:   {K} VXA semantic tokens (--vxa-color-primary: {hex}, --vxa-color-background: {hex}, ...)
  Spacing:  {base_unit}px base unit — {Tailwind default scale / custom}
  Font:     {family}
  Radius:   {base_radius}px base

Components found:
  • {name} — vxaBase: {VxaComponent or "custom"} — fields: {N} — behavior: {static|accordion|...}
  ...

Next steps:
  Use the synopsis JSON as input for jira-ticket-developer → xmc-component
  to generate Sitecore items and Next.js component code.
```
