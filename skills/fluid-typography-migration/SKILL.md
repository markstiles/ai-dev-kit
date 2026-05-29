# fluid-typography-migration

**Use when**: adding a new fluid type size to the VXA design system, or migrating components from `text-vxa-*` (legacy breakpoint-stepped system) to `text-{size}-fluid` (continuous `clamp()` scaling). Trigger phrases: "add a new type size", "create a fluid typography utility", "migrate text-vxa classes", "add heading-X or body-X fluid style", "add fluid font size to Figma and code".

---

## Background

VXA uses two typography systems in parallel:

| System | Classes | How it scales |
|---|---|---|
| **Legacy** | `text-vxa-xs` … `text-vxa-10xl` | Stepped via `@media` breakpoints in `text-vxa.css` |
| **Fluid** | `text-body-xs-fluid` … `text-heading-a-fluid` | Continuous `clamp()` via CSS custom properties |

All new work uses the fluid system. Both `brand-a.css` and `brand-b.css` define `--vxa-font-size-{name}-fluid: clamp(...)` values; `inline.css` maps them to Tailwind `--text-{name}-fluid` utilities (Tailwind v4 companion variable pattern — line-height auto-included via `--text-{name}-fluid--line-height`).

---

## Semantic Size → Class Mapping

When migrating `text-vxa-*` to `text-*-fluid`, use this table:

| Legacy class | Fluid class | Notes |
|---|---|---|
| `text-vxa-xs` | `text-body-xs-fluid` | |
| `text-vxa-sm` | `text-body-sm-fluid` | |
| `text-vxa-base` | `text-body-base-fluid` | |
| `text-vxa-lg` | `text-body-lg-fluid` | |
| `text-vxa-xl` | `text-body-xl-fluid` | |
| `text-vxa-2xl` | `text-heading-c-fluid` | |
| `text-vxa-3xl` | `text-heading-d-fluid` | |
| `text-vxa-5xl` | `text-heading-b-fluid` | |
| `text-vxa-8xl` | `text-heading-a-fluid` | |

After migrating, **remove** any co-located `leading-*` class from the same element — fluid utilities include line-height automatically via the companion variable.

---

## Track 1 — Figma: Add Variables + Text Styles

### A. Determine values

For a new semantic size `{name}`:
- **min** = smaller raw px value (e.g. 32px = `fontSize/2xl`)
- **max** = larger raw px value (e.g. 40px = `fontSize/4xl`)
- **lineHeight** = the max-size line-height px value (from the `lineHeight/*` raw tokens)

Raw variable IDs in the "Tailwind CSS Font Classes" collection (`VariableCollectionId:4364:4123`):

| Token name | Variable ID | px value |
|---|---|---|
| fontSize/sm | 10115:1037 | 16 |
| fontSize/base | 10115:1031 | 20 |
| fontSize/lg | 10115:1055 | 24 |
| fontSize/xl | 10115:1047 | 28 |
| fontSize/2xl | 10115:1050 | 32 |
| fontSize/3xl | 10115:1045 | 36 |
| fontSize/4xl | 10115:1044 | 40 |
| fontSize/5xl | *(look up)* | 48 |
| lineHeight/xl | 10115:1004 | 36 |
| lineHeight/2xl | 10115:1013 | 44 |
| lineHeight/4xl | 10115:1000 | 56 |

Use `mcp_figma_get_variable_defs` on `x176INVldhyzhNAPEANvMh` to look up any IDs not listed.

### B. Create Figma variables

Create 4 variables under "Tailwind CSS Font Classes" collection with `mcp_figma_use_figma`:
```
fontSize/{name}-min   → alias to fontSize/{raw-min-token}  (mode 4364:0 and 6449:2)
fontSize/{name}-max   → alias to fontSize/{raw-max-token}
lineHeight/{name}     → explicit value: {lineHeight-px}  (both modes)
```
> The fluid clamp() variable itself is NOT stored in Figma — it is computed in CSS.

### C. Create Figma text styles

For each new semantic size, create **min** and **max** text styles across all 4 font families, using this naming pattern:

```
{family}/{semantic}-min/{weight}
{family}/{semantic}-max/{weight}
```

- `{family}` = `informational` | `body` | `accent` | `heading`
- 9 weights per variant: `thin`, `extralight`, `light`, `normal`, `medium`, `semibold`, `bold`, `extrabold`, `black`
- Font family: `Inter` (all 4 families currently use Inter)
- **Min styles**: `setBoundVariable('fontSize', minVar)` only — no line-height binding
- **Max styles**: `setBoundVariable('fontSize', maxVar)` + `setBoundVariable('lineHeight', lhVar)`

```javascript
// Template: create all min/max styles for one new semantic
const families = ['informational', 'body', 'accent', 'heading'];
const weights = [
  { name: 'thin', style: 'Thin' }, { name: 'extralight', style: 'Extra Light' },
  { name: 'light', style: 'Light' }, { name: 'normal', style: 'Regular' },
  { name: 'medium', style: 'Medium' }, { name: 'semibold', style: 'Semi Bold' },
  { name: 'bold', style: 'Bold' }, { name: 'extrabold', style: 'Extra Bold' },
  { name: 'black', style: 'Black' },
];

// Pre-fetch variables using full ID string (MUST include "VariableID:" prefix)
const minVar = await figma.variables.getVariableByIdAsync('VariableID:XXXXX:X');
const maxVar = await figma.variables.getVariableByIdAsync('VariableID:XXXXX:X');
const lhVar  = await figma.variables.getVariableByIdAsync('VariableID:XXXXX:X');

for (const family of families) {
  for (const w of weights) {
    await figma.loadFontAsync({ family: 'Inter', style: w.style });
    
    const minStyle = figma.createTextStyle();
    minStyle.name = `${family}/{semantic}-min/${w.name}`;
    minStyle.fontName = { family: 'Inter', style: w.style };
    minStyle.fontSize = minPx;
    minStyle.setBoundVariable('fontSize', minVar);
    
    const maxStyle = figma.createTextStyle();
    maxStyle.name = `${family}/{semantic}-max/${w.name}`;
    maxStyle.fontName = { family: 'Inter', style: w.style };
    maxStyle.fontSize = maxPx;
    maxStyle.setBoundVariable('fontSize', maxVar);
    maxStyle.setBoundVariable('lineHeight', lhVar);
  }
}
```

> **Critical API note**: `getVariableByIdAsync` requires the full `VariableID:` prefix (e.g. `'VariableID:16650:4'`). Passing just `'16650:4'` returns null.

### D. Update component nodes

Bind each direct text node's `fontSize` to the appropriate semantic max variable (Figma shows at desktop/max breakpoint). Use `setBoundVariable('fontSize', variable)` with the max-size variable for each pixel size:

| Text node size | Semantic variable |
|---|---|
| 80px | `fontSize/heading-a-max` (VariableID:16443:3) |
| 56px | `fontSize/heading-b-max` (VariableID:16443:5) |
| 40px | `fontSize/heading-d-max` (VariableID:16650:3) |
| 36px | `fontSize/heading-c-max` (VariableID:16443:7) |
| 32px | `fontSize/body-xl-max` (VariableID:16650:5) |
| 28px | `fontSize/body-lg-max` (VariableID:16443:9) |
| 24px | `fontSize/body-base-max` (VariableID:16443:11) |
| 20px | `fontSize/body-sm-max` (VariableID:16443:13) |
| 16px | `fontSize/body-xs-max` (VariableID:16549:3) |
| 14px | `fontSize/body-xs-min` (VariableID:16549:2) |

**Critical**: Only bind **direct** text nodes (IDs without `;`). Instance override nodes (IDs containing `;`) inherit from their master component and cannot have `setBoundVariable` applied directly.

```javascript
// Template: bind all direct text nodes in a list of component IDs
const findDirectTextNodes = (node) => {
  const results = [];
  const traverse = (n) => {
    if (n.id.includes(';')) return; // skip instance overrides
    if (n.type === 'TEXT') results.push(n);
    if ('children' in n) n.children.forEach(traverse);
  };
  traverse(node);
  return results;
};

for (const cid of componentIds) {
  const node = await figma.getNodeByIdAsync(cid);
  const textNodes = findDirectTextNodes(node);
  for (const tn of textNodes) {
    const varId = sizeToVarId[tn.fontSize]; // from table above
    if (!varId) continue;
    const variable = await figma.variables.getVariableByIdAsync(varId);
    tn.setBoundVariable('fontSize', variable);
  }
}
```

---

## Track 2 — CSS: Add clamp() Utilities

### A. Compute the clamp() value

Viewport range: **704px** (44rem, sm) → **1280px** (80rem, xl). Delta: **576px**.

```
slope_vw   = (max_px - min_px) / 576 * 100       → in vw units
offset_px  = min_px - (slope_vw / 100) * 704
offset_rem = offset_px / 16
```

Result: `clamp({min_rem}, calc({offset_rem}rem + {slope_vw}vw), {max_rem})`

**Example — heading-d (32px → 40px):**
- slope_vw = 8/576 × 100 = **1.3889**
- offset_px = 32 − 1.3889/100 × 704 = 32 − 9.7778 = **22.2222px → 1.3889rem**
- Result: `clamp(2rem, calc(1.3889rem + 1.3889vw), 2.5rem)`

**Example — body-xl (24px → 32px):**
- slope_vw = 8/576 × 100 = **1.3889**
- offset_px = 24 − 9.7778 = 14.2222px → **0.8889rem**
- Result: `clamp(1.5rem, calc(0.8889rem + 1.3889vw), 2rem)`

### B. Update brand-a.css and brand-b.css

Both files have identical typography CSS structures. Add 3 lines in the `--vxa-font-size-*` section (alphabetical order), and 1 line in `--vxa-line-height-*`:

```css
/* In font-size section, alphabetically after heading-c */
--vxa-font-size-{name}-fluid: clamp(...);
--vxa-font-size-{name}-max: {max_rem};
--vxa-font-size-{name}-min: {min_rem};

/* In line-height section */
--vxa-line-height-{name}: {ratio};   /* e.g. lineHeight_px / max_px */
```

### C. Update inline.css

Add 4 entries in the `--text-*` section (alphabetical), and 1 entry in `--leading-*`:

```css
/* font-size section */
--text-{name}-fluid: var(--vxa-font-size-{name}-fluid);
--text-{name}-fluid--line-height: var(--vxa-line-height-{name});
--text-{name}-max: var(--vxa-font-size-{name}-max);
--text-{name}-min: var(--vxa-font-size-{name}-min);

/* leading section */
--leading-{name}: var(--vxa-line-height-{name});
```

---

## Track 3 — TSX: Migrate Class Names

For a **full system migration** (replacing all `text-vxa-*` with fluid classes), run:

```bash
cd headapps/nextjs-content-sdk/src
find . -name "*.tsx" | xargs sed -i '' \
  -e 's/text-vxa-8xl/text-heading-a-fluid/g' \
  -e 's/text-vxa-5xl/text-heading-b-fluid/g' \
  -e 's/text-vxa-3xl/text-heading-d-fluid/g' \
  -e 's/text-vxa-2xl/text-heading-c-fluid/g' \
  -e 's/text-vxa-xl/text-body-xl-fluid/g' \
  -e 's/text-vxa-lg/text-body-lg-fluid/g' \
  -e 's/text-vxa-base/text-body-base-fluid/g' \
  -e 's/text-vxa-sm/text-body-sm-fluid/g' \
  -e 's/text-vxa-xs/text-body-xs-fluid/g'
```

> **Note**: `text-vxa-4xl`, `text-vxa-6xl`, `text-vxa-7xl`, `text-vxa-9xl`, `text-vxa-10xl` are rarely used in components; map them to the nearest semantic heading size if encountered.

For adding a **single new size** to components (e.g. after creating `heading-d-fluid`), update specific files manually using `replace_string_in_file` or search with `grep_search`.

**Remove co-located `leading-*` classes**: search each migrated file for `leading-` on the same element as a `text-*-fluid` class and remove the `leading-*` override (the fluid utility includes line-height automatically). Caution: review each occurrence — sometimes `leading-*` is intentional for a non-fluid element on the same line.

---

## Track 4 — tw-merge Config

File: `headapps/nextjs-content-sdk/src/lib/tw-merge-config.js`

Register all `text-*-fluid` variants under the `font-size` class group so `twMerge()` can detect and resolve conflicts:

```js
'font-size': [
  'text',
  { 'text-vxa': ["xs","sm","base","md","lg","xl","2xl","3xl","4xl","5xl","6xl","7xl","8xl","9xl","10xl"] },  // legacy compat
  { 'text-body': [
    'xs-min', 'xs-max', 'xs', 'xs-fluid',
    'sm-min', 'sm-max', 'sm', 'sm-fluid',
    'base-min', 'base-max', 'base', 'base-fluid',
    'lg-min', 'lg-max', 'lg', 'lg-fluid',
    'xl-min', 'xl-max', 'xl', 'xl-fluid',
  ]},
  { 'text-heading': [
    'a-min', 'a-max', 'a', 'a-fluid',
    'b-min', 'b-max', 'b', 'b-fluid',
    'c-min', 'c-max', 'c', 'c-fluid',
    'd-min', 'd-max', 'd', 'd-fluid',
  ]},
],
```

When adding a new size (e.g., `heading-e`), append `'e-min', 'e-max', 'e', 'e-fluid'` to the `text-heading` array.

---

## Verification

```bash
# Confirm no remaining text-vxa-* in TSX files (excluding unused sizes)
grep -r "text-vxa-" src --include="*.tsx" | grep -v "4xl\|6xl\|7xl\|9xl\|10xl"

# Confirm new fluid variables are present in both theme files
grep "heading-d\|body-xl" src/styles/themes/brand-a.css src/styles/themes/brand-b.css

# Confirm inline.css mappings exist
grep "heading-d\|body-xl" src/styles/themes/inline.css
```

---

## Key File Locations

| Purpose | Path |
|---|---|
| Brand A theme | `headapps/nextjs-content-sdk/src/styles/themes/brand-a.css` |
| Brand B theme | `headapps/nextjs-content-sdk/src/styles/themes/brand-b.css` |
| Tailwind utility map | `headapps/nextjs-content-sdk/src/styles/themes/inline.css` |
| Legacy text utilities | `headapps/nextjs-content-sdk/src/styles/text-vxa.css` |
| tw-merge config | `headapps/nextjs-content-sdk/src/lib/tw-merge-config.js` |
| Figma file key | `x176INVldhyzhNAPEANvMh` |
| Figma font classes collection | `VariableCollectionId:4364:4123` |
