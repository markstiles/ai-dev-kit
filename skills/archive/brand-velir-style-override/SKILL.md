---
name: "brand-velir-style-override"
description: "Style a VXA component to match velir.com by diffing computed CSS between velir.com and localhost:3000, verifying the DOM selector, then writing a brand-scoped override in brand-velir.css. Use when: styling a component, making it look like velir.com, matching the live site, theme override, component styling, CSS override, brand-velir."
argument-hint: "Name of the component to style (e.g. 'Services section', 'Promo card')"
---

# Brand Velir Style Override

## Overview

Workflow for styling a VXA component to match velir.com exactly using computed-style diffing, selector verification, and brand-scoped CSS overrides.

**Override file:** `headapps/nextjs-content-sdk/src/styles/themes/brand-velir.css`
**Scope class:** `.brand-velir`

---

## Mandatory Steps (do not skip any)

### Step 1: Identify the target DOM element

Run this Playwright script on localhost:3000 to identify which `[data-component]` attribute and element tag wrap the content to style:

```js
// [scripts/identify-element.js]
const { chromium } = require('./node_modules/playwright');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Users/danield/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe' });
  const p = await b.newPage();
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.goto('http://localhost:3000', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('[data-component]', { timeout: 15000 });
  const map = await p.evaluate((keyword) => {
    const allEls = [...document.querySelectorAll('*')];
    const match = allEls.find(el => el.textContent.trim().startsWith(keyword));
    if (!match) return { error: 'not found' };
    let el = match;
    const chain = [];
    while (el && chain.length < 10) {
      chain.push({
        tag: el.tagName,
        dataComponent: el.dataset ? el.dataset.component : '',
        classes: String(el.className || '').substring(0, 80)
      });
      el = el.parentElement;
    }
    return chain;
  }, 'KEYWORD_FROM_CONTENT');
  console.log(JSON.stringify(map, null, 2));
  await b.close();
})();
```

Replace `KEYWORD_FROM_CONTENT` with the first few unique words in the section (e.g. `Digital Transformation`).

**Key rule:** `[data-component="RichText"]` IS the `.prose` wrapper itself — not a parent of it. So write selectors as `[data-component="RichText"] h2`, never `[data-component="RichText"] .prose h2`.

---

### Step 2: Verify selector match count on localhost BEFORE writing CSS

```js
document.querySelectorAll('.brand-velir [data-component="RichText"] h2').length
// Must return > 0. If 0, selector is wrong — fix it before continuing.
```

Use the ancestor chain from Step 1 to build the selector, then verify it in Playwright `page.evaluate()`.

---

### Step 3: Diff computed styles — velir.com vs localhost

Run [scripts/style-diff.js](./scripts/style-diff.js) (see below) to extract `getComputedStyle` from both sites for the same selector and print the differences. Only write overrides for properties that actually differ.

Properties to always check:

**Component-level spacing and layout — check these on the outermost component element and its immediate content wrapper div:**
- `paddingTop`, `paddingBottom` on `[data-component="X"]` (VXA defaults are often 48px; velir.com sections are commonly 96px)
- `paddingLeft`, `paddingRight` on the inner content wrapper (VXA defaults `px-4` = 16px; velir.com bleed containers are often 30px)
- `max-width` on the inner content wrapper (velir.com commonly constrains content to ~1170px centered; VXA defaults to full-width)
- Walk the **direct children** of the component's inner `<div>` and record their `tag`, `gridArea`, `order`, and `marginBottom`. Compare this structural list to velir.com's equivalent children. This reveals when a CTA or element is in the wrong position (e.g. bottom-left when it should be top-right).

**Typography & color:**
- `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`
- `color`, `backgroundColor`
- `paddingTop/Bottom/Left/Right`, `marginTop`
- `borderRadius`, `textDecoration`, `display`

**CTA links and buttons — always inspect separately:**
VXA ButtonBase renders with filled-button Tailwind classes (`bg-primary`, `px-4 py-2`, `rounded-default`) that override nearly every visual property. Never assume a button will look like a plain link. For every CTA in the component:
- Extract `backgroundColor`, `color`, `borderRadius`, `padding`, `fontSize`, `fontWeight`, `gap` from both sites
- Check for SVG icons: `hasSvg`, `svgHTML` (the icon type and direction may differ — e.g. external-link ↗ vs right-arrow →)
- If velir.com shows a plain text link (transparent background, no border radius, no padding), override all filled-button properties explicitly and hide the VXA SVG icon with `display: none`, using `::after` content for any arrow character
- If the CTA position differs (e.g. velir.com places it top-right while VXA stacks it after the content), use CSS Grid `grid-template-areas` on the inner wrapper to reposition it without touching the component markup

**Images — always check these explicitly for any component that contains images:**
- Rendered `width` and `height` of all `<img>` and image container elements (via `getBoundingClientRect()`)
- `aspect-ratio` on image containers (VXA default is `16/9` via `--aspect-ratio-dynamic-img`)
- `object-fit` and `object-position`
- Grid or flex layout of the image row: `grid-template-columns`, `flex-basis`

If velir.com images are a different aspect ratio or size, override the CSS custom properties that drive VXA's image layout:
```css
/* Square images (1:1) */
.brand-velir [data-component="SomeComponent"] .image-container {
  --img-width: 1;
  --img-height: 1;
}
/* Portrait images (e.g. 300:513) */
.brand-velir [data-component="SomeComponent"] .image-container {
  --img-width: 300;
  --img-height: 513;
}
```

To override grid column proportions, target the `.grid` inside the component:
```css
.brand-velir [data-component="SomeComponent"] .grid {
  grid-template-columns: 510fr 300fr 300fr;
}
```

---

### Step 4: Write the override in brand-velir.css

- Append to the `/* Component overrides scoped to brand-velir */` section at the bottom of `brand-velir.css`
- Scope every rule with `.brand-velir`
- **ASCII-only in comments** — no em-dashes (`--`), smart quotes, curly quotes, or any non-ASCII character. These cause `CssSyntaxError: Missing opening {` that crashes the dev server.
- Do NOT use `!important` unless the property is set by a responsive media query (e.g. typography utilities with breakpoint overrides)

Example:
```css
/* RichText h2: velir.com uses 30px / weight 300 */
.brand-velir [data-component="RichText"] h2 {
  font-size: 1.875rem;
  font-weight: 300;
  line-height: 1.25;
}
```

---

### Step 5: Verify the dev server compiled cleanly

Check the terminal running `npm run start` for:
- `GET / 200` = success
- `CssSyntaxError` = CSS has illegal characters — fix and re-save

If the error persists after fixing the CSS (webpack cached the bad state):
1. Kill processes on port 3000: `Get-NetTCPConnection -LocalPort 3000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`
2. Delete `.next/`: `Remove-Item -Recurse -Force .next`
3. Restart: `npm run start`

---

### Step 6: Take Playwright screenshots at multiple viewports and validate

Test at **all three breakpoints** — velir.com is responsive and so is VXA. A style can look correct at one width and break at another.

**Required viewports:** 1440px, 1024px, 768px (and 480px if the component has a single-column mobile layout).

For each viewport:
- Scroll to the component and screenshot
- Verify image dimensions and grid layout with `getBoundingClientRect()` + `getComputedStyle(grid).gridTemplateColumns`
- Compare against velir.com at the same viewport

If the 3-column (desktop) and 2-column (tablet) layouts need different image proportions, use a `@container` block so the override only activates when the grid switches:

```css
/* Default: square images at all sizes */
.brand-velir [data-component="SomeComponent"] .image-container {
  --img-width: 1;
  --img-height: 1;
}

/* 3-column desktop: unequal columns + portrait images for cards 2 and 3 */
@container (min-width: 1024px) {
  .brand-velir [data-component="SomeComponent"] .grid {
    grid-template-columns: 510fr 300fr 300fr;
  }
  .brand-velir [data-component="SomeComponent"] [data-component="SomeItem"]:nth-child(n+2) .image-container {
    --img-width: 300;
    --img-height: 513;
  }
}
```

Use `@container` rather than `@media` — VXA uses container queries (`@container`) for all responsive grid changes, so the breakpoint must match the container's width, not the viewport.

If differences remain, loop back to Step 3 with the specific property that is still wrong.

---

## Common Pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| Override has no effect | Selector doesn't match — count is 0 | Run selector check (Step 2) |
| Override has no effect at desktop widths | Responsive utility class wins | Add `!important` to the property |
| `CssSyntaxError: Missing opening {` | Non-ASCII character in CSS comment | Replace with ASCII-only text, clear `.next/`, restart |
| Alignment off between columns | JSS `<RichText>` wraps in `<div>`, so `prose > :first-child { mt: 0 }` doesn't apply to grandchildren | Add `.brand-velir [data-component="RichText"] > div > *:first-child { margin-top: 0; }` |
| Images are wrong aspect ratio | VXA defaults to 16:9 via `--aspect-ratio-dynamic-img`; velir.com may use 1:1 or portrait | Override `--img-width` / `--img-height` on `.image-container` |
| Image fix breaks at another breakpoint | Override applied globally, but proportions differ per layout | Wrap the override in `@container (min-width: ...)` |
| Grid columns are equal but velir.com is unequal | VXA grid defaults to equal columns | Override `grid-template-columns` with `fr` units inside the right `@container` block |
| Both sites show same value | Property is already correct -- skip it | No override needed |
| CTA is in wrong position (e.g. bottom vs. top-right) | VXA stacks children vertically by default | Use CSS Grid `grid-template-areas` on the inner wrapper div to reposition without touching markup |
| CTA looks like a button but velir.com shows a plain text link | VXA ButtonBase applies filled-button classes | Override `background-color: transparent`, `border-radius: 0`, `padding: 0`, hide the SVG, add `::after` arrow if needed |
| Section feels "tight" or padded differently | VXA section padding defaults (48px) differ from velir.com (often 96px) | Override `padding-top/bottom` on `[data-component="X"]` and add `max-width` + side padding on its inner `> div` |

---

## Project Reference

- Dev server: `http://localhost:3000`
- Playwright node_modules: `$env:TEMP/node_modules/playwright`
- Chromium exe: `C:/Users/danield/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe`
- Run scripts from: `Set-Location $env:TEMP; node script.js`
