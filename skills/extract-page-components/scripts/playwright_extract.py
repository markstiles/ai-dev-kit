#!/usr/bin/env python3
"""
playwright_extract.py — extract HTML, computed styles, and screenshots at 3 viewports.

Usage:
    python playwright_extract.py <TARGET_URL> <OUTPUT_DIR>

Outputs (all in OUTPUT_DIR):
    page_html.html                     — full DOM at desktop viewport (1440px)
    screenshot_mobile.png              — full-page screenshot at 375px
    screenshot_tablet.png              — full-page screenshot at 768px
    screenshot_laptop.png              — full-page screenshot at 1280px
    screenshot_desktop.png             — full-page screenshot at 1440px
    computed_mobile.json               — computed style tree at 375px
    computed_tablet.json               — computed style tree at 768px
    computed_laptop.json               — computed style tree at 1280px
    computed_desktop.json              — computed style tree at 1440px
    component_regions.json             — bounding rects of candidate component roots
"""

import json
import os
import sys

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("Installing playwright...")
    os.system("pip install playwright -q && python -m playwright install chromium -q")
    from playwright.sync_api import sync_playwright

TARGET_URL = sys.argv[1]
OUTPUT_DIR = sys.argv[2]
os.makedirs(OUTPUT_DIR, exist_ok=True)

VIEWPORTS = [
    {"width": 375,  "height": 812,  "name": "mobile"},
    {"width": 768,  "height": 1024, "name": "tablet"},
    {"width": 1280, "height": 900,  "name": "laptop"},
    {"width": 1440, "height": 900,  "name": "desktop"},
]

# Properties we care about for generating React/Tailwind
COMPUTED_PROPS = [
    "display", "flexDirection", "flexWrap", "alignItems", "justifyContent",
    "flexGrow", "flexShrink", "flexBasis", "flex",
    "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
    "gap", "rowGap", "columnGap",
    "fontSize", "fontWeight", "lineHeight", "letterSpacing", "fontFamily",
    "fontStyle", "textDecoration", "textAlign", "textTransform", "whiteSpace",
    "color", "backgroundColor", "backgroundImage", "backgroundSize",
    "backgroundPosition", "backgroundRepeat",
    "borderRadius", "borderTopLeftRadius", "borderTopRightRadius",
    "borderBottomLeftRadius", "borderBottomRightRadius",
    "borderWidth", "borderTopWidth", "borderRightWidth",
    "borderBottomWidth", "borderLeftWidth",
    "borderColor", "borderStyle",
    "outline", "outlineColor", "outlineWidth",
    "width", "height", "maxWidth", "minWidth", "maxHeight", "minHeight",
    "position", "top", "right", "bottom", "left", "zIndex",
    "overflow", "overflowX", "overflowY",
    "boxShadow", "opacity", "transform", "transition",
    "gridTemplateColumns", "gridTemplateRows", "gridColumn", "gridRow", "gridArea",
    "objectFit", "objectPosition", "aspectRatio",
    "listStyle", "listStyleType",
    "cursor", "pointerEvents", "userSelect",
]

# JS to extract the full computed style tree from the DOM
JS_EXTRACT_TREE = """
(props) => {
    const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'meta', 'link', 'head']);
    const MAX_DEPTH = 8;

    function extractElement(el, depth) {
        if (depth > MAX_DEPTH) return null;
        if (SKIP_TAGS.has(el.tagName.toLowerCase())) return null;

        const computed = window.getComputedStyle(el);
        const styles = {};
        for (const prop of props) {
            const cssProp = prop.replace(/([A-Z])/g, '-$1').toLowerCase();
            const val = computed.getPropertyValue(cssProp).trim();
            if (val) styles[prop] = val;
        }

        const rect = el.getBoundingClientRect();
        const scrollY = window.scrollY || 0;

        // Get text content only for leaf-level text nodes
        let textContent = null;
        if (el.children.length === 0) {
            textContent = el.textContent.trim().slice(0, 200) || null;
        }

        // Detect if this is a likely component root
        const classes = Array.from(el.classList);
        const isComponentRoot = (
            ['section', 'nav', 'header', 'footer', 'main', 'aside', 'article'].includes(el.tagName.toLowerCase()) ||
            classes.some(c => c.length > 6 && !c.startsWith('hds-') && !/^[a-z]$/.test(c))
        );

        return {
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            classes,
            styles,
            rect: {
                x: Math.round(rect.x),
                y: Math.round(rect.y + scrollY),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
            },
            textContent,
            isComponentRoot,
            children: Array.from(el.children)
                .map(c => extractElement(c, depth + 1))
                .filter(Boolean),
        };
    }

    return extractElement(document.body, 0);
}
"""

# JS to extract candidate component regions (top-level sections)
JS_COMPONENT_REGIONS = """
() => {
    const candidates = [];
    const COMPONENT_SELECTORS = [
        'section', 'nav', 'header', 'footer',
        '[class*="Section"]', '[class*="section"]',
        '[class*="Hero"]', '[class*="hero"]',
        '[class*="Nav"]', '[class*="Footer"]',
        '[class*="Carousel"]', '[class*="carousel"]',
        '[class*="Banner"]', '[class*="Accordion"]',
    ];

    const seen = new Set();
    for (const sel of COMPONENT_SELECTORS) {
        for (const el of document.querySelectorAll(sel)) {
            if (seen.has(el)) continue;
            seen.add(el);

            // Skip tiny or invisible elements
            const rect = el.getBoundingClientRect();
            const scrollY = window.scrollY || 0;
            if (rect.width < 100 || rect.height < 40) continue;

            const classes = Array.from(el.classList);
            candidates.push({
                tag: el.tagName.toLowerCase(),
                id: el.id || null,
                classes,
                selector: el.id ? '#' + el.id : (classes.length ? '.' + classes[0] : el.tagName.toLowerCase()),
                rect: {
                    x: Math.round(rect.x),
                    y: Math.round(rect.y + scrollY),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                },
            });
        }
    }
    return candidates;
}
"""

results = {}

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])

    for vp in VIEWPORTS:
        name = vp["name"]
        print(f"[{name}] Navigating to {TARGET_URL} at {vp['width']}px...")

        page = browser.new_page(
            viewport={"width": vp["width"], "height": vp["height"]},
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        )

        try:
            page.goto(TARGET_URL, wait_until="networkidle", timeout=30000)
        except Exception:
            page.goto(TARGET_URL, wait_until="domcontentloaded", timeout=30000)

        # Scroll to trigger lazy loading
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(1000)
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(500)

        # Screenshot
        screenshot_path = os.path.join(OUTPUT_DIR, f"screenshot_{name}.png")
        page.screenshot(path=screenshot_path, full_page=True)
        print(f"[{name}] Screenshot saved: {screenshot_path}")

        # Computed style tree
        print(f"[{name}] Extracting computed styles...")
        tree = page.evaluate(JS_EXTRACT_TREE, COMPUTED_PROPS)

        tree_path = os.path.join(OUTPUT_DIR, f"computed_{name}.json")
        with open(tree_path, "w") as f:
            json.dump(tree, f)
        print(f"[{name}] Computed styles saved: {tree_path}")

        results[name] = {"viewport": vp, "screenshot": screenshot_path, "tree": tree_path}

        # At desktop viewport, also save the HTML and component regions
        if name == "desktop":
            html = page.content()
            html_path = os.path.join(OUTPUT_DIR, "page_html.html")
            with open(html_path, "w") as f:
                f.write(html)
            print(f"[desktop] HTML saved: {html_path}")

            regions = page.evaluate(JS_COMPONENT_REGIONS)
            regions_path = os.path.join(OUTPUT_DIR, "component_regions.json")
            with open(regions_path, "w") as f:
                json.dump(regions, f, indent=2)
            print(f"[desktop] Component regions: {len(regions)} candidates")

        page.close()

    browser.close()

# Save run manifest
manifest_path = os.path.join(OUTPUT_DIR, "extraction_manifest.json")
with open(manifest_path, "w") as f:
    json.dump({"url": TARGET_URL, "viewports": results}, f, indent=2)

print(f"\nExtraction complete. Manifest: {manifest_path}")
