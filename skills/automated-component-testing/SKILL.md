---
name: automated-component-testing
description: "Run automated visual, functional, accessibility, and VXA convention testing on a VXA component via Storybook. Trigger after figma-implement-design completes and the FigmaDefault story is in place. Use when: testing visual parity between Storybook and Figma, running WCAG 2.2 AA accessibility audit, validating Playwright functional behaviors, or checking VXA code conventions. Trigger phrases: 'test this component', 'run automated testing', 'compare to Figma', 'check accessibility', 'verify conventions'."
argument-hint: "Component name or Figma node URL (e.g., HeroBanner or https://figma.com/design/...)"
---

# Automated Component Testing

Run 4 testing phases against a VXA component in Storybook: visual parity against Figma, functional behavior, WCAG 2.2 AA accessibility, and VXA code conventions. All artifacts are written to `headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/`.

**All shell commands run from the repository root** (`velir-xmcloud-accelerator/`). Replace `{ComponentName}`, `{kebab-name}`, `{fileKey}`, `{nodeId}` with actual values before running.

Pre-built scripts in `skills/automated-component-testing/scripts/` handle all repeatable tasks — do not write these scripts from scratch.

## PREREQUISITE: FigmaDefault Story

This skill requires a `FigmaDefault` named export in the component's `.stories.tsx` file, created by `figma-implement-design`. Without it, visual testing produces inaccurate diffs.

The `FigmaDefault` story must have:
- `layout: 'fullscreen'` — removes Storybook chrome from screenshots
- Exact Figma placeholder text
- Stable image URLs (`https://picsum.photos/id/{n}/{w}/{h}` or local `/assets/` paths)
- A JSDoc comment with the Figma node ID

If `FigmaDefault` does not exist, stop and ask the developer to run `figma-implement-design` first.

## Inputs

| Input | Source | Required |
|-------|--------|----------|
| Component name (PascalCase) | Conversation / file path | Yes |
| Component directory path | Filesystem | Yes |
| Figma file key + node ID | Conversation / previous skill output | Yes |
| Storybook base URL | Default: `http://localhost:6006` | Yes |

---

## Phase 0 — Setup

### Step 0.1 — Verify Storybook Is Running

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:6006
```

Result must be `200`. If not, prompt the user:
```bash
cd headapps/nextjs-content-sdk && npm run storybook
```

### Step 0.2 — Install Dependencies

`@playwright/test` and `playwright` are separate packages — both are required. Install browser binaries too:

```bash
cd headapps/nextjs-content-sdk && \
  npm ls @playwright/test playwright pixelmatch pngjs @axe-core/playwright 2>/dev/null \
  || npm install --save-dev @playwright/test playwright pixelmatch pngjs @axe-core/playwright

npx --prefix headapps/nextjs-content-sdk playwright install chromium
```

### Step 0.2b — Verify playwright.config.ts baseURL

```bash
grep -n "baseURL" headapps/nextjs-content-sdk/playwright.config.ts
```

If `baseURL` is set to `localhost:3000` (Next.js dev server), update it to `localhost:6006`. Using the wrong base URL causes all Playwright tests to fail silently with unresolved URLs.

### Step 0.3 — Create Output Directories

```bash
mkdir -p headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/{visual,functional,accessibility}
```

### Step 0.4 — Determine Storybook Iframe URL

```
http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story
```

Verify it loads (returns 200) before continuing. If the story isn't found, check the Storybook sidebar for the correct story ID — the `title` in the meta object determines the ID prefix.

---

## Phase 0.5 — VXA Convention Pre-Check

Catch anti-patterns before running expensive visual tests.

```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/check-conventions.mjs" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/conventions-report.json"
```

If violations are reported, present them to the user:

```
🔍 VXA Convention Pre-Check — {n} issue(s) found.

Would you like to:
  1. Fix these issues now and re-run tests
  2. Continue with current state (issues noted in report)
  3. Skip testing for now
```

If the user chooses **option 1**, apply fixes using file editing tools, then restart from Phase 0.

---

## Phase 1 — Figma Export

Export the component's native Figma frame as a PNG for the visual diff. The export path depends on which Figma MCP is available.

### Detect Export Path

**Try local Figma MCP first** — run a lightweight probe via `use_figma`:
```javascript
return figma.version;
```
- **Success → Path A** (local MCP, no token needed)
- **Error → Path B** (REST API, `FIGMA_ACCESS_TOKEN` required)

### Path A — Local MCP

Load the `figma:figma-use` skill, then export via `use_figma`:

```javascript
const node = figma.getNodeById('{nodeId}');
const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } });
let binaryString = '';
const chunkSize = 512;
for (let i = 0; i < bytes.length; i += chunkSize) {
  binaryString += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
}
return { base64: btoa(binaryString), width: node.width, height: node.height };
```

Write to disk and note the returned `width` and `height` — use them exactly in Phase 2:

```bash
node -e "
  require('fs').writeFileSync(
    'headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/visual/figma-native.png',
    Buffer.from('{returned-base64}', 'base64')
  );
"
```

### Path B — Remote MCP + REST API

`get_screenshot` renders the frame in chat for visual reference (call it), then fetch the pre-signed URL via the REST API to pass to `visual-diff.mjs`:

```
mcp_figma_get_screenshot(fileKey, nodeId)
```

```bash
# URL-encode the node ID colons: 123:456 → 123%3A456
ENCODED_NODE=$(echo "{nodeId}" | sed 's/:/\%3A/g')
FIGMA_RESPONSE=$(curl -s \
  -H "X-FIGMA-TOKEN: $FIGMA_ACCESS_TOKEN" \
  "https://api.figma.com/v1/images/{fileKey}?ids=${ENCODED_NODE}&format=png&scale=1")
S3_URL=$(echo "$FIGMA_RESPONSE" | node -e "
  const d = JSON.parse(require('fs').readFileSync('/dev/stdin','utf8'));
  process.stdout.write(Object.values(d.images)[0]);
")
```

If `FIGMA_ACCESS_TOKEN` is not set:
```bash
echo "FIGMA_ACCESS_TOKEN is ${FIGMA_ACCESS_TOKEN:+set}${FIGMA_ACCESS_TOKEN:-NOT SET}"
```
If missing, ask the user to set it (tokens are created at Figma → Account Settings → Personal Access Tokens). If they cannot, offer to skip visual testing entirely.

---

## Phase 2 — Visual Testing

### Step 2.1 — Capture Storybook Screenshot

Use the exact dimensions from the Figma export. Do not guess or use defaults.

**Path A** (dimensions from `figma.exportAsync()` return value):
```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/capture-screenshot.mjs" \
  "http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/visual/component-native.png" \
  {returned.width} {returned.height}
```

**Path B** (read dimensions from the S3 URL PNG before capturing):
```bash
read FIGMA_W FIGMA_H < <(node --input-type=module <<EOF
import { PNG } from 'pngjs';
const res = await fetch("$S3_URL");
const buf = Buffer.from(await res.arrayBuffer());
const img = PNG.sync.read(buf);
process.stdout.write(img.width + ' ' + img.height + '\\n');
EOF
)
node "$HOME/.copilot/skills/automated-component-testing/scripts/capture-screenshot.mjs" \
  "http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/visual/component-native.png" \
  $FIGMA_W $FIGMA_H
```

### Step 2.2 — Run Visual Diff

**Path A** (Figma PNG on disk):
```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/visual-diff.mjs" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/visual"
```

**Path B** (Figma PNG fetched in memory via `--figma-url`):
```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/visual-diff.mjs" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/visual" \
  --figma-url "$S3_URL"
```

Generates `diff-native.png` and `visual-summary.json` in the visual directory.

### Step 2.3 — Interpret Results

| Similarity | Status | Action |
|------------|--------|--------|
| 95–100% | ✅ PASS | Ship it |
| 90–94.9% | ⚠️ WARN | Review diff — may be font/anti-aliasing variance |
| 85–89.9% | ⚠️ WARN | Run vision analysis — likely fixable issues |
| < 85% | ❌ FAIL | Run vision analysis — content or layout problems |

Expected rendering variance (not actionable): font hinting differences, sub-pixel border rounding, anti-aliasing on rounded corners, and test-context inflation when the component renders at full viewport width but ships inside a narrow grid column.

### Step 2.4 — Vision-Assisted Failure Analysis (when similarity < 95%)

Load `diff-native.png` and compare visually against the Figma reference and Storybook screenshot to diagnose root causes. Look for:

- **Content mismatches** (wrong text, dates) → DateField `format` prop or wrong mock data
- **Timezone bugs** (date off by one day) → missing `timeZone: 'UTC'`
- **Anti-pattern components** (manual styling instead of VXA primitives) → `<Badge>`, `<Button>` misuse
- **Layout shifts** → container queries, padding, Tailwind class typos
- **Color/theme mismatches** → `getColorClassNamesCva` or color scheme prop issues

For each issue found, provide: root cause, exact fix with before/after code, file path and line number.

Ask the user:
```
Apply these fixes?
  1. Yes — apply all and re-run visual tests
  2. Review individually
  3. Skip — continue with current results
```

If the user approves, apply fixes, re-run Steps 2.1–2.2, and report the score improvement.

---

## Phase 3 — Functional Testing

### Step 3.1 — Identify Interactive Behaviors

Inspect the component's props interface for interactive patterns. Reference `references/functional-behaviors.md` for matching test patterns.

If the component is purely static (no interactive behavior), skip Phase 3 and note "No functional requirements — static component."

### Step 3.2 — Generate Playwright Spec

Create `headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/functional/functional.spec.ts`.

**Base template:**

```typescript
import { test, expect } from '@playwright/test';

const STORY_URL = 'http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story';

test.describe('{ComponentName} — Functional Tests', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(STORY_URL, { waitUntil: 'networkidle' });
  });

  // Add tests using patterns from references/functional-behaviors.md
  // Use data-testid, role, and aria-* selectors — not CSS class names
});
```

**Apply these adjustments based on component type — these are not optional nice-to-haves, they prevent hard failures:**

**Video/media components** — `networkidle` hangs indefinitely on streaming URLs; abort media requests and use `domcontentloaded`:
```typescript
test.beforeEach(async ({ page }) => {
  await page.route('**/*.mp4', route => route.abort());
  await page.route('**/*.webm', route => route.abort());
  await page.goto(STORY_URL, { waitUntil: 'domcontentloaded' });
});
```

**Scroll-triggered / intersection-observed components** — `IntersectionObserver` never fires in Playwright headless; mock it so animated/conditional state is visible:
```typescript
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        setTimeout(() => cb([{ isIntersecting: true } as IntersectionObserverEntry], this), 0);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  await page.goto(STORY_URL, { waitUntil: 'networkidle' });
});
```

**Assertion patterns to use:**

| Scenario | Use | Not |
|----------|-----|-----|
| Boolean HTML attributes (`muted`, `autoplay`, `controls`) | `expect(await page.evaluate(el => (el as HTMLVideoElement).muted)).toBe(true)` | `toHaveAttribute('muted', '')` — inconsistent across Playwright versions |
| Sitecore `<Text>` component content | `page.locator('h2').filter({ hasText: 'Title' })` | `getByText('Title')` — misses span-wrapped content |
| Visible elements | `toBeVisible()` | `toHaveClass(...)` |

### Step 3.3 — Run Tests

```bash
cd headapps/nextjs-content-sdk && npx playwright test \
  src/components/vxa/{kebab-name}/automated-testing/functional/functional.spec.ts \
  --reporter=json \
  --output=src/components/vxa/{kebab-name}/automated-testing/functional/
```

---

## Phase 4 — Accessibility Testing

### Step 4.1 — Run axe-core Audit

```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/run-axe.mjs" \
  "http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/accessibility/axe-report.json"
```

The script automatically excludes Storybook wrapper violations. Read `axe-report.json` and report `componentViolations` grouped by severity.

| Severity | Verdict |
|----------|---------|
| 0 critical + 0 serious | ✅ PASS |
| Any serious or critical | ❌ FAIL (blocker) |
| Minor only | ⚠️ WARN |

### Step 4.2 — Test Keyboard Navigation

```bash
node "$HOME/.copilot/skills/automated-component-testing/scripts/run-keyboard-nav.mjs" \
  "http://localhost:6006/iframe.html?id=components-{kebab-name}--figma-default&viewMode=story" \
  "headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/accessibility/keyboard-nav.json"
```

Read `keyboard-nav.json` and flag:
- Any interactive element missing a focus indicator → **FAIL**
- Tab order that skips interactive elements or follows unexpected visual order → **FAIL**
- 0 focusable elements in an interactive component → **FAIL**

### Step 4.3 — Verify ARIA Patterns

Inspect the rendered DOM (read source files, cross-reference axe output) for:
- All images have `alt` text or `aria-hidden="true"` if decorative
- Interactive elements have accessible names (label, aria-label, or aria-labelledby)
- `aria-expanded`, `aria-selected`, `aria-hidden` states update correctly on interaction
- No skipped heading levels within the component
- Color contrast meets WCAG 2.2 AA (4.5:1 normal, 3:1 large text)

---

## Phase 5 — VXA Conventions Check

The `check-conventions.mjs` script already ran in Phase 0.5 and saved `conventions-report.json`. Read that output for the report.

Additionally review source files manually for patterns the script cannot detect:

| Convention | What to check |
|-----------|--------------|
| `getColorClassNamesCva` | Used for all color scheme variant theming |
| Optional field gating | `{(!!fields.x?.value \|\| isPageEditing) && ...}` pattern for all optional fields |
| `var(--vxa-*)` tokens | CSS custom properties used instead of hardcoded values |
| Correct SDK imports | `@sitecore-content-sdk/nextjs` — not `@sitecore-jss/*` |
| No `any` types | TypeScript interfaces fully typed |

Report each violation with file path, line number, convention, and what needs to change.

---

## Phase 6 — Generate Report

Create `headapps/nextjs-content-sdk/src/components/vxa/{kebab-name}/automated-testing/TESTING-REPORT.md`:

```markdown
# Automated Testing Report: {ComponentName}

**Figma Node:** {fileKey}?node-id={nodeId}
**Storybook Story:** components-{kebab-name}--figma-default
**Date:** {ISO date}
**Figma Export:** {Local MCP | Remote MCP + REST API}

## Summary

| Phase | Status | Details |
|-------|--------|---------|
| Visual Testing | PASS/WARN/FAIL | {similarity %} |
| Functional Testing | PASS/FAIL/SKIP | {x/y tests passed} |
| Accessibility | PASS/WARN/FAIL | {violation counts} |
| VXA Conventions | PASS/FAIL | {violation count} |

## Overall Verdict: {PASS / NEEDS ATTENTION / FAIL}

---

## Phase 2 — Visual Testing

| Viewport | Width | Figma Frame | Similarity | Verdict |
|----------|-------|-------------|-----------|---------|
| Native | {n}px | {ComponentName} source node | {x}% | PASS/WARN/FAIL |

### Observations
{Notes on expected rendering variance vs. actionable differences.}

### Artifacts
- [Figma reference](./visual/figma-native.png)
- [Component screenshot](./visual/component-native.png)
- [Visual diff](./visual/diff-native.png)
- [Visual summary](./visual/visual-summary.json)

---

## Phase 3 — Functional Testing

| Test | Status | Notes |
|------|--------|-------|
| {test name} | PASS/FAIL | {details} |

---

## Phase 4 — Accessibility

### axe-core Summary
- Critical: {n} | Serious: {n} | Moderate: {n} | Minor: {n}

### Violations
{Each: rule ID, impact, affected element, recommended fix}

### Keyboard Navigation
{Pass/fail with tab order summary and focus indicator findings}

---

## Phase 5 — VXA Conventions

### Violations
{File, line, rule, fix}
```

---

## Critical Rules

- **Always use the iframe URL** — never the full Storybook UI URL. The iframe removes toolbar/sidebar chrome that corrupts screenshots.
- **Verify `FigmaDefault` story exists** before Phase 1 — missing story invalidates the visual test.
- **Use exact Figma frame dimensions** for the Storybook viewport — never guess or use defaults.
- **`get_screenshot` is for visual reference only** — it renders in chat but produces no file on disk. Use `figma.exportAsync()` (local MCP) or the REST API (remote MCP) for the diff PNG.
- **Run from the repository root** — all paths in commands are relative to `velir-xmcloud-accelerator/`.
- **Include remediation guidance** for every failure — report problems AND how to fix them.
