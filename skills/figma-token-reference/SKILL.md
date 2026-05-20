---
name: figma-token-reference
description: "Use when: creating a visual token reference style guide page in Figma, building a living style guide from Figma variables, or documenting all design tokens visually in Figma. This is OPTIONAL — token extraction via figma-extract-tokens uses get_variable_defs directly and does not require this page. Use this skill only when designers want a visual reference of all tokens in the Figma file."
---

# Figma Token Reference Skill

This skill builds a **Token Reference** page in an open Figma file. The page contains one frame per mode — each with **every design token** (across all collections) bound to a node property. Running `get_design_context` on any of these frames extracts all tokens as CSS variable references without requiring a Figma Enterprise plan.

When invoked, execute the workflow below autonomously. Do not just describe the steps — run the code, check the output, and report what was built.

---

## What this builds

A `🔑 Token Reference` page containing:
- **`Token Reference — main` frame** — a single container that holds all token sections; cloned once per mode in Step 10 to produce mode-specific frames
- **Color swatches** — one swatch per color variable (across all collections), fill bound to the color variable
- **FLOAT token nodes** — one node per FLOAT variable, using a binding strategy matched to each category:
  - `spacing/*` → paddingLeft + itemSpacing
  - `radius/*` → all four cornerRadius properties
  - `fontSize/*`, `lineHeight/*`, `letterSpacing/*`, `fontWeight/*` → text node bindings
  - `opacity/*` → frame opacity
  - `border-width/*` → strokeWeight
  - `blur/*`, `breakpoint/*`, `container/*`, `width/*`, `height/*`, `min-width/*`, `max-width/*` → paddingLeft (generic fallback that reliably produces CSS var output)
- **STRING token nodes** — one text node per STRING variable, with fontFamily/fontStyle bindings attempted
- **One clone per mode per collection** — each multi-mode collection gets its own set of frames with `setExplicitVariableModeForCollection` applied

---

## Step 1 — Load the figma-use skill

Before writing any `use_figma` code, load the figma-use skill to get API rules, gotchas, and patterns. This is mandatory.

---

## Step 2 — Verify variable access and inventory all collections

Run this to confirm API access and get a complete picture of all collections, modes, and variable counts:

```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
return collections.map(c => ({
  name: c.name,
  id: c.id,
  modes: c.modes.map(m => ({ name: m.name, id: m.modeId })),
  varCount: c.variableIds.length
}));
```

**If `collections` is empty:** The Figma MCP plugin lacks `variablesReadOnlyEnabled: true` in its manifest, or the file is on the Free plan. Fall through to the export path (Step 3B).

**If collections are returned:** Note how many collections there are, how many modes each has, and the total variable count. This is the ground truth you'll verify against in Step 11.

---

## Step 3 — Build the variable map

### Step 3A — Direct API path

Build a comprehensive lookup of all variables across all collections:

```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const varMap = {};
for (const c of collections) {
  for (const id of c.variableIds) {
    const v = await figma.variables.getVariableByIdAsync(id);
    varMap[id] = {
      id: v.id,
      name: v.name,
      resolvedType: v.resolvedType,
      collectionId: c.id,
      collectionName: c.name,
      scopes: v.scopes
    };
  }
}

// Summarize by collection and type for planning
const summary = {};
for (const v of Object.values(varMap)) {
  const key = `${v.collectionName} [${v.resolvedType}]`;
  summary[key] = (summary[key] || 0) + 1;
}
return { total: Object.keys(varMap).length, summary };
```

Review the summary before building. You should see counts per collection per type — these are your targets for 100% coverage.

### Step 3B — Export path (fallback for Free plan or blocked access)

Ask the user to export each variable collection from Figma:

1. Open the Variables panel → right-click each collection → **Export variables**
2. Share the JSON file paths

Parse the exports and proceed to Step 4 using the data in place of the live API.

---

## Step 4 — Create the Token Reference page

```javascript
let page = figma.root.children.find(p => p.name === '🔑 Token Reference');
if (!page) {
  page = figma.createPage();
  page.name = '🔑 Token Reference';
}
await figma.setCurrentPageAsync(page);
return { pageId: page.id, childCount: page.children.length };
```

---

## Step 4.5 — Create the main container frame

All token sections (Steps 5–8) are appended into this frame. Step 10 clones it once per mode per collection — the name must be exactly `Token Reference — main`.

**Width constants** — define these at the top of every subsequent script:
```javascript
const PADDING = 60;          // frame padding on each side
const CONTENT_WIDTH = 1920;  // width of all grids inside the frame
const TOTAL_WIDTH = CONTENT_WIDTH + PADDING * 2; // 2040
```

These constants drive the wrapped grids in Steps 5 and 6. A `CONTENT_WIDTH` of 1920px fits ~22 color cards (80px) or ~20 FLOAT cards (88px) per row before wrapping.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));

const PADDING = 60;
const CONTENT_WIDTH = 1920;
const TOTAL_WIDTH = CONTENT_WIDTH + PADDING * 2;

let mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');
if (!mainFrame) {
  mainFrame = figma.createFrame();
  mainFrame.name = 'Token Reference — main';
  mainFrame.layoutMode = 'VERTICAL';
  mainFrame.primaryAxisSizingMode = 'AUTO';
  // CRITICAL: counterAxisSizingMode must be FIXED with explicit width so child
  // WRAP grids have a known parent width to wrap against
  mainFrame.counterAxisSizingMode = 'FIXED';
  mainFrame.resize(TOTAL_WIDTH, 100);
  mainFrame.itemSpacing = 80;
  mainFrame.paddingTop = 60;
  mainFrame.paddingBottom = 60;
  mainFrame.paddingLeft = PADDING;
  mainFrame.paddingRight = PADDING;
  mainFrame.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  figma.currentPage.appendChild(mainFrame);
}

return { mainFrameId: mainFrame.id, totalWidth: TOTAL_WIDTH };
```

Store `mainFrameId` — each subsequent step fetches the frame by name and appends its section.

---

## Step 5 — Build the color swatches section

Loop over **all** COLOR variables from **all** collections. Within each collection, group variables by name prefix (e.g. `slate`, `red`, `background`) and render each group as a **wrapped horizontal grid** of swatch cards. This keeps the palette compact — hundreds of colors fit in a fraction of the vertical space a plain list would require.

**Scaffold pattern for Steps 5–8:** Every section script must (1) set current page, (2) fetch `mainFrame` by name, (3) append into it.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

const CONTENT_WIDTH = 1920; // must match Step 4.5

await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });

function makeText(chars, size, style, color) {
  const t = figma.createText();
  t.fontName = { family: 'Inter', style };
  t.fontSize = size;
  t.characters = String(chars);
  t.fills = [{ type: 'SOLID', color }];
  return t;
}

const collections = figma.variables.getLocalVariableCollections();

for (const c of collections) {
  const colorVars = [];
  for (const id of c.variableIds) {
    const v = figma.variables.getVariableById(id);
    if (v.resolvedType === 'COLOR') colorVars.push(v);
  }
  if (colorVars.length === 0) continue;

  const section = figma.createFrame();
  section.name = `Colors: ${c.name}`;
  section.layoutMode = 'VERTICAL';
  section.primaryAxisSizingMode = 'AUTO';
  section.counterAxisSizingMode = 'AUTO';
  section.itemSpacing = 20;
  section.fills = [];
  section.appendChild(makeText(`🎨  ${c.name}`, 22, 'Bold', { r: 0.1, g: 0.1, b: 0.1 }));

  // Group by name prefix (first path segment)
  const groups = {};
  for (const v of colorVars) {
    const prefix = v.name.includes('/') ? v.name.split('/')[0] : '_ungrouped';
    if (!groups[prefix]) groups[prefix] = [];
    groups[prefix].push(v);
  }

  for (const [prefix, vars] of Object.entries(groups)) {
    const catGroup = figma.createFrame();
    catGroup.name = prefix;
    catGroup.layoutMode = 'VERTICAL';
    catGroup.primaryAxisSizingMode = 'AUTO';
    catGroup.counterAxisSizingMode = 'AUTO';
    catGroup.itemSpacing = 8;
    catGroup.fills = [];
    if (prefix !== '_ungrouped') {
      catGroup.appendChild(makeText(prefix, 12, 'Medium', { r: 0.5, g: 0.5, b: 0.5 }));
    }

    // CRITICAL: layoutWrap='WRAP' needs primaryAxisSizingMode='FIXED' + explicit resize()
    // to know when to wrap. 'AUTO' keeps all cards in one endless row.
    const grid = figma.createFrame();
    grid.name = `${prefix}__grid`;
    grid.layoutMode = 'HORIZONTAL';
    grid.layoutWrap = 'WRAP';
    grid.primaryAxisSizingMode = 'FIXED';
    grid.counterAxisSizingMode = 'AUTO';
    grid.resize(CONTENT_WIDTH, 10); // height auto-adjusts; width drives wrap breakpoint
    grid.itemSpacing = 6;
    grid.counterAxisSpacing = 6;
    grid.fills = [];

    for (const variable of vars) {
      // Card: 80px fixed width, vertical — colored swatch on top, short label below
      const card = figma.createFrame();
      card.name = variable.name;
      card.layoutMode = 'VERTICAL';
      card.primaryAxisSizingMode = 'AUTO';
      card.counterAxisSizingMode = 'FIXED';
      card.resize(80, 10);
      card.itemSpacing = 4;
      card.paddingBottom = 6;
      card.paddingLeft = 4;
      card.paddingRight = 4;
      card.cornerRadius = 4;
      card.clipsContent = true;
      card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
      card.strokes = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
      card.strokeWeight = 1;

      const swatch = figma.createFrame();
      swatch.name = 'swatch';
      swatch.resize(80, 32);
      swatch.cornerRadius = 4;
      // setBoundVariableForPaint returns a NEW paint — must capture and reassign
      const basePaint = { type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } };
      const boundPaint = figma.variables.setBoundVariableForPaint(basePaint, 'color', variable);
      swatch.fills = [boundPaint];

      // Show only the suffix (after the prefix) to keep labels short
      const shortName = variable.name.includes('/') ? variable.name.split('/').slice(1).join('/') : variable.name;
      const label = makeText(shortName, 9, 'Regular', { r: 0.35, g: 0.35, b: 0.35 });
      label.textAutoResize = 'WIDTH_AND_HEIGHT';

      card.appendChild(swatch);
      card.appendChild(label);
      grid.appendChild(card);
    }

    catGroup.appendChild(grid);
    section.appendChild(catGroup);
  }

  mainFrame.appendChild(section);
}

return { colorCollectionCount: collections.length };
```

**Critical rules:**
- `setBoundVariableForPaint` returns a NEW paint — capture the return value and assign it to `node.fills`
- Only `SOLID` paints support color variable binding
- **`layoutWrap = 'WRAP'` requires `primaryAxisSizingMode = 'FIXED'` + `resize(CONTENT_WIDTH, ...)` — without the explicit width, Figma renders all cards in one endless row instead of wrapping**
- Color cards are 80px wide; FLOAT cards (Step 6) are 88px wide — at 1920px content width this gives ~22 and ~20 columns respectively
- Always append into `mainFrame` — never set x/y manually when auto-layout is active

---

## Step 6 — Build sections for ALL FLOAT variables

This step handles every FLOAT variable across every collection using a routing strategy keyed on the variable's name prefix (the segment before the first `/`). Every category must produce at least one node with a real binding so `get_design_context` can extract the CSS variable reference.

Each FLOAT variable gets a **card** (88px fixed-width, VERTICAL auto-layout) containing a token visualization node and a short label. Cards for each category tile into a **wrapped horizontal grid** — same pattern as Step 5 color swatches but 88px wide.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

const CONTENT_WIDTH = 1920; // must match Step 4.5

await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });
await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });

// Emoji labels for human readability
const CATEGORY_LABELS = {
  radius: '⬜ Border Radius', opacity: '👁 Opacity', 'border-width': '▭ Border Width',
  spacing: '↔ Spacing', fontSize: '🔤 Font Sizes', lineHeight: '↕ Line Heights',
  letterSpacing: '✦ Letter Spacing', fontWeight: '𝗪 Font Weight',
  blur: '☁ Blur', breakpoint: '📐 Breakpoints', container: '📦 Container',
  width: '↔ Widths', height: '↕ Heights', 'min-width': '→ Min Widths',
  'max-width': '← Max Widths',
};

function makeCard(variable, tokenNode) {
  const card = figma.createFrame();
  card.name = variable.name;
  card.layoutMode = 'VERTICAL';
  card.primaryAxisSizingMode = 'AUTO';
  card.counterAxisSizingMode = 'FIXED';
  card.resize(88, 10);
  card.itemSpacing = 4;
  card.paddingTop = 4;
  card.paddingBottom = 6;
  card.paddingLeft = 4;
  card.paddingRight = 4;
  card.cornerRadius = 4;
  card.clipsContent = true;
  card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  card.strokes = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
  card.strokeWeight = 1;

  card.appendChild(tokenNode);

  const shortName = variable.name.includes('/')
    ? variable.name.split('/').slice(-1)[0]
    : variable.name;
  const label = figma.createText();
  label.fontName = { family: 'Inter', style: 'Regular' };
  label.fontSize = 9;
  label.characters = shortName;
  label.fills = [{ type: 'SOLID', color: { r: 0.35, g: 0.35, b: 0.35 } }];
  card.appendChild(label);

  return card;
}

function makeGrid(name) {
  const grid = figma.createFrame();
  grid.name = name + '__grid';
  grid.layoutMode = 'HORIZONTAL';
  grid.layoutWrap = 'WRAP';
  grid.primaryAxisSizingMode = 'FIXED'; // CRITICAL — 'AUTO' won't wrap
  grid.counterAxisSizingMode = 'AUTO';
  grid.resize(CONTENT_WIDTH, 10);
  grid.itemSpacing = 6;
  grid.counterAxisSpacing = 6;
  grid.fills = [];
  return grid;
}

const collections = figma.variables.getLocalVariableCollections();

for (const c of collections) {
  const grouped = {};
  for (const id of c.variableIds) {
    const v = figma.variables.getVariableById(id);
    if (v.resolvedType !== 'FLOAT') continue;
    const category = v.name.split('/')[0];
    if (!grouped[category]) grouped[category] = [];
    grouped[category].push(v);
  }
  if (Object.keys(grouped).length === 0) continue;

  const collectionSection = figma.createFrame();
  collectionSection.name = `FLOAT: ${c.name}`;
  collectionSection.layoutMode = 'VERTICAL';
  collectionSection.primaryAxisSizingMode = 'AUTO';
  collectionSection.counterAxisSizingMode = 'AUTO';
  collectionSection.itemSpacing = 24;
  collectionSection.fills = [];

  const sectionTitle = figma.createText();
  sectionTitle.fontName = { family: 'Inter', style: 'Bold' };
  sectionTitle.fontSize = 22;
  sectionTitle.characters = `⚙️  ${c.name} — Tokens`;
  sectionTitle.fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1 } }];
  collectionSection.appendChild(sectionTitle);

  for (const [category, vars] of Object.entries(grouped)) {
    const catSection = figma.createFrame();
    catSection.name = category;
    catSection.layoutMode = 'VERTICAL';
    catSection.primaryAxisSizingMode = 'AUTO';
    catSection.counterAxisSizingMode = 'AUTO';
    catSection.itemSpacing = 8;
    catSection.fills = [];

    const catLabel = figma.createText();
    catLabel.fontName = { family: 'Inter', style: 'Medium' };
    catLabel.fontSize = 13;
    catLabel.characters = CATEGORY_LABELS[category] || `📏 ${category}`;
    catLabel.fills = [{ type: 'SOLID', color: { r: 0.4, g: 0.4, b: 0.4 } }];
    catSection.appendChild(catLabel);

    const grid = makeGrid(category);

    for (const variable of vars) {
      let tokenNode;

      if (category === 'radius') {
        // Bind all four corners individually — cornerRadius alone doesn't produce CSS vars
        tokenNode = figma.createFrame();
        tokenNode.resize(60, 20);
        tokenNode.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
        tokenNode.setBoundVariable('topLeftRadius', variable);
        tokenNode.setBoundVariable('topRightRadius', variable);
        tokenNode.setBoundVariable('bottomLeftRadius', variable);
        tokenNode.setBoundVariable('bottomRightRadius', variable);

      } else if (category === 'opacity') {
        tokenNode = figma.createFrame();
        tokenNode.resize(60, 20);
        tokenNode.fills = [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.8 } }];
        tokenNode.setBoundVariable('opacity', variable);

      } else if (category === 'border-width') {
        tokenNode = figma.createFrame();
        tokenNode.resize(60, 20);
        tokenNode.fills = [];
        tokenNode.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
        tokenNode.strokeWeight = 1;
        tokenNode.setBoundVariable('strokeWeight', variable);

      } else if (category === 'spacing') {
        // paddingLeft + itemSpacing reliably surface CSS var refs in get_design_context
        tokenNode = figma.createFrame();
        tokenNode.layoutMode = 'HORIZONTAL';
        tokenNode.primaryAxisSizingMode = 'AUTO';
        tokenNode.counterAxisSizingMode = 'AUTO';
        tokenNode.fills = [];
        tokenNode.setBoundVariable('paddingLeft', variable);
        tokenNode.setBoundVariable('itemSpacing', variable);
        const dot = figma.createFrame();
        dot.resize(4, 4);
        dot.cornerRadius = 2;
        dot.fills = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 } }];
        tokenNode.appendChild(dot);

      } else if (category === 'fontSize') {
        tokenNode = figma.createText();
        tokenNode.fontName = { family: 'Inter', style: 'Regular' };
        tokenNode.characters = 'Aa';
        tokenNode.setBoundVariable('fontSize', variable);

      } else if (category === 'lineHeight') {
        tokenNode = figma.createText();
        tokenNode.fontName = { family: 'Inter', style: 'Regular' };
        tokenNode.characters = 'Aa';
        try { tokenNode.setBoundVariable('lineHeight', variable); } catch(e) {}

      } else if (category === 'letterSpacing') {
        tokenNode = figma.createText();
        tokenNode.fontName = { family: 'Inter', style: 'Regular' };
        tokenNode.characters = 'Aa';
        try { tokenNode.setBoundVariable('letterSpacing', variable); } catch(e) {}

      } else if (category === 'fontWeight') {
        tokenNode = figma.createText();
        tokenNode.fontName = { family: 'Inter', style: 'Regular' };
        tokenNode.characters = 'Aa';
        try { tokenNode.setBoundVariable('fontWeight', variable); } catch(e) {}

      } else {
        // Generic fallback: blur, breakpoint, container, width, height, min-width, max-width, etc.
        // paddingLeft reliably surfaces the CSS var ref; visual indicator may be clipped for large values
        // but the binding persists for get_design_context extraction
        tokenNode = figma.createFrame();
        tokenNode.layoutMode = 'HORIZONTAL';
        tokenNode.primaryAxisSizingMode = 'AUTO';
        tokenNode.counterAxisSizingMode = 'AUTO';
        tokenNode.fills = [];
        tokenNode.setBoundVariable('paddingLeft', variable);
        const dot = figma.createFrame();
        dot.resize(4, 4);
        dot.cornerRadius = 2;
        dot.fills = [{ type: 'SOLID', color: { r: 0.7, g: 0.7, b: 0.7 } }];
        tokenNode.appendChild(dot);
      }

      tokenNode.name = variable.name; // name on the token node for coverage check
      const card = makeCard(variable, tokenNode);
      grid.appendChild(card);
    }

    catSection.appendChild(grid);
    collectionSection.appendChild(catSection);
  }

  mainFrame.appendChild(collectionSection);
}

return { status: 'FLOAT sections built' };
```

**Why width/height use paddingLeft instead of direct binding:** Width/height variable bindings exist in Figma but do NOT appear in `get_design_context` output as CSS var references. Padding and gap bindings do.

**Why plain frames instead of ellipses:** The Figma MCP rasterizes ellipse nodes as images, causing `get_design_context` to return an image URL instead of CSS var references for the parent frame.

**Visual note on large-value categories:** For breakpoints, container sizes, widths, and heights (values like 640–1920px), the paddingLeft indicator pushes the dot indicator outside the 88px clipped card — the card outline is visible but appears empty. This is aesthetic only; the variable binding is intact and `get_design_context` still extracts the CSS var reference.

---

## Step 7 — Build the STRING variables section

STRING variables hold font family names, style names, and utility class strings. Bind `fontFamily` and `fontStyle` categories where possible; fall back to a labeled text node for anything else.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

const collections = await figma.variables.getLocalVariableCollectionsAsync();

for (const c of collections) {
  const stringVars = [];
  for (const id of c.variableIds) {
    const v = await figma.variables.getVariableByIdAsync(id);
    if (v.resolvedType === 'STRING') stringVars.push(v);
  }
  if (stringVars.length === 0) continue;

  const section = figma.createFrame();
  section.name = `STRING: ${c.name}`;
  section.layoutMode = 'VERTICAL';
  section.primaryAxisSizingMode = 'AUTO';
  section.counterAxisSizingMode = 'AUTO';
  section.itemSpacing = 4;
  section.fills = [];

  for (const variable of stringVars) {
    const text = figma.createText();
    text.name = variable.name;
    text.characters = variable.name;

    const category = variable.name.split('/')[0];
    if (category === 'fontFamily') {
      try { text.setBoundVariable('fontFamily', variable); } catch(e) {}
    } else if (category === 'fontStyle') {
      try { text.setBoundVariable('fontStyle', variable); } catch(e) {}
    }
    // Other STRING types (disabled, utility strings) — the named text node alone
    // is sufficient for get_design_context to surface the variable

    section.appendChild(text);
  }

  mainFrame.appendChild(section);
}

return { status: 'STRING sections built' };
```

---

## Step 8 — Build the typography text styles section

Apply Figma text styles via `textStyleId` — this is what triggers full typography variable output (font-family, font-size, line-height, letter-spacing) from `get_design_context`:

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

const styles = await figma.getLocalTextStylesAsync();
if (styles.length === 0) return { textStyleCount: 0 };

const section = figma.createFrame();
section.name = 'Typography Styles';
section.layoutMode = 'VERTICAL';
section.primaryAxisSizingMode = 'AUTO';
section.counterAxisSizingMode = 'AUTO';
section.itemSpacing = 8;
section.fills = [];

for (const style of styles) {
  const sample = figma.createText();
  sample.name = style.name;
  sample.characters = style.name;
  await figma.loadFontAsync({ family: style.fontName.family, style: style.fontName.style });
  sample.textStyleId = style.id;
  section.appendChild(sample);
}

mainFrame.appendChild(section);
return { textStyleCount: styles.length };
```

**What `textStyleId` produces in `get_design_context`:**
```
font-[family-name:var(--heading-1/font-family,Inter)]
text-[length:var(--heading-1/font-size,48px)]
leading-[var(--heading-1/line-height,48px)]
tracking-[var(--heading-1/letter-spacing,0px)]
```

---

## Step 9 — Build the shadows section (visual only)

Shadow color variable binding (`setBoundVariableForEffect`) is broken for aliased color variables — it throws "can only bind color variables to color" even when `resolvedType` is `COLOR`. Build shadows visually without variable bindings and document as a known limitation.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

const shadowFrame = figma.createFrame();
shadowFrame.name = 'Shadows (visual reference)';
shadowFrame.resize(80, 80);
shadowFrame.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
shadowFrame.effects = [{
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.1 },
  offset: { x: 0, y: 4 },
  radius: 16,
  spread: 0,
  visible: true,
  blendMode: 'NORMAL'
}];
mainFrame.appendChild(shadowFrame);
return { status: 'shadows section added (visual only)' };
```

---

## Step 10 — Create per-mode clones

Discover all collections with more than one mode and clone the main frame once per mode, applying `setExplicitVariableModeForCollection` to each clone. Collections with a single mode (e.g., a raw color palette with just "Value") are skipped — they have no modes to differentiate.

**Batch in groups of 3** — cloning a large frame (12,000px+ tall) times out if you try to clone all 9 modes at once. Run three separate `use_figma` calls, 3 clones each, tracking `xOffset` across calls by using `index` to compute position.

```javascript
// First, discover all modes and build a flat list
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

const allCollections = figma.variables.getLocalVariableCollections();
const allModes = [];
for (const c of allCollections.filter(col => col.modes.length > 1)) {
  for (const m of c.modes) {
    allModes.push({ collectionName: c.name, collectionId: c.id, modeId: m.modeId, modeName: m.name });
  }
}
return allModes.map((m, i) => ({ ...m, index: i + 1 }));
// → Use returned list to drive 3 batches below
```

Then for each batch of 3, run a script like:

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');
const FRAME_GAP = 60;

// Provide the slice of allModes for this batch, with their global index
const batch = [
  { collectionName: 'Color Semantics', collectionId: 'VariableCollectionId:...', modeId: '...', modeName: 'Brand A', index: 1 },
  // ...
];

const results = [];
for (const { collectionName, collectionId, modeId, modeName, index } of batch) {
  const clone = mainFrame.clone();
  figma.currentPage.appendChild(clone);
  clone.name = `Token Reference — ${collectionName} / ${modeName}`;
  clone.x = mainFrame.x + index * (mainFrame.width + FRAME_GAP);
  clone.y = mainFrame.y;
  const collection = figma.variables.getVariableCollectionById(collectionId);
  if (collection) clone.setExplicitVariableModeForCollection(collection, modeId);
  results.push({ name: clone.name, id: clone.id });
}
return { created: results.length, createdNodeIds: results.map(r => r.id), frames: results };
```

**Why include the collection name in the clone name:** A file may have multiple multi-mode collections (e.g., "Color Semantics" with 4 brand modes AND "Tailwind CSS Classes" with 2 brand modes AND "Tailwind CSS Font Classes" with 3 responsive modes). Each needs its own set of frames so each collection's modes can be extracted independently.

**Re-cloning after edits:** If you resize the main frame or add sections after mode clones already exist, delete the stale clones and re-run this step. Clones are snapshots — they don't auto-update.

---

## Step 11 — Verify 100% variable coverage

After building all sections, compare the total variable population against the nodes actually created. This catches any variables that were missed.

```javascript
await figma.setCurrentPageAsync(figma.root.children.find(p => p.name === '🔑 Token Reference'));
const mainFrame = figma.currentPage.children.find(n => n.name === 'Token Reference — main');

// Enumerate ALL variable names across ALL collections
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const allVarNames = new Set();
for (const c of collections) {
  for (const id of c.variableIds) {
    const v = await figma.variables.getVariableByIdAsync(id);
    allVarNames.add(v.name);
  }
}

// Collect all node names inside the main frame
function collectNames(node, names = new Set()) {
  names.add(node.name);
  if ('children' in node) {
    for (const child of node.children) collectNames(child, names);
  }
  return names;
}
const nodeNames = collectNames(mainFrame);

const missing = [...allVarNames].filter(name => !nodeNames.has(name));

return {
  totalVars: allVarNames.size,
  covered: allVarNames.size - missing.length,
  missingCount: missing.length,
  missingVars: missing // full list — fix any gaps before proceeding
};
```

**If `missingCount > 0`:** For each missing variable name, determine its category (name prefix) and create a node using the appropriate binding strategy from Step 6 or 7. Re-run the check until `missingCount === 0`.

Then call `get_design_context` on the main frame node ID to count extracted CSS variable references:

```javascript
// Count unique var(--name) patterns in the get_design_context output
// Parse the output for: var(--name, value) patterns
```

---

## Step 12 — Report results

```
✅ Token Reference page built in [Figma file name]

Collections covered:
  • [Collection name]: N COLOR vars × M modes
  • [Collection name]: N FLOAT vars (categories: spacing, radius, fontSize, ...) × M modes
  • [Collection name]: N STRING vars × M modes

Sections created:
  • Colors: N swatches across M collections
  • FLOAT tokens: N nodes across K categories
  • STRING tokens: N text nodes
  • Typography: N text styles
  • Shadows: 1 visual swatch (no variable binding — known Figma API limitation)

Frames:
  • Token Reference — main (base frame)
  • Token Reference — [Collection] / [Mode] (node ID: ...)
  • ... (one per mode per multi-mode collection)

Coverage check:
  • Total variables: N
  • Covered: N
  • Missing: 0 ✅

Next step: Run get_design_context on node [id] to extract all tokens.
```

---

## Key gotchas (enforce these throughout)

| Pitfall | Fix |
|---------|-----|
| `setBoundVariableForPaint` — paint not updated | Capture return value: `const p = figma.variables.setBoundVariableForPaint(base, 'color', v); node.fills = [p]` |
| Width/height binding produces no CSS var | Use `paddingLeft` instead — it reliably surfaces in `get_design_context` |
| Ellipse children rasterized as image | Use `figma.createFrame()` with `cornerRadius`, not `figma.createEllipse()` |
| `layoutSizingHorizontal = 'FILL'` before append | Always set AFTER `parent.appendChild(child)` |
| `figma.currentPage` resets each call | Call `await figma.setCurrentPageAsync(page)` at the top of every script |
| Shadow color binding error | Skip `setBoundVariableForEffect` for aliased COLOR vars — known Figma API bug |
| `figma.notify()` throws "not implemented" | Never use it — use `return` for output |
| Missing variables after build | Run Step 11 coverage check; patch any gaps before cloning (Step 10) |
| Clone naming collision | Include collection name in clone name when multiple collections have multiple modes |
