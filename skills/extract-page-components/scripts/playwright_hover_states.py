#!/usr/bin/env python3
"""
playwright_hover_states.py — Capture hover, focus, and active states for interactive elements.

Two-pass strategy:
  Pass 1 (Tailwind fast path): If the site uses Tailwind, hover: / focus-visible: / active:
    classes are already in the DOM markup — extract them directly. Ground truth, no inference.
  Pass 2 (Playwright state capture): For non-Tailwind sites or to fill gaps, launch a browser,
    find interactive elements, trigger states programmatically, diff computed styles.

Usage:
  python3 playwright_hover_states.py <url> <page_html_path> <component_regions_json> <output_dir>

Outputs per component in <output_dir>:
  hover_{name}.json — { "source": "tailwind"|"devtools", "elements": [ { "selector", "tag",
                          "role", "states": { "hover": {...}, "focus": {...}, "active": {...} } } ] }
"""

import sys
import json
import re
import asyncio
from pathlib import Path
from collections import defaultdict

# ---------------------------------------------------------------------------
# Pass 1 — Tailwind class extraction from HTML
# ---------------------------------------------------------------------------

STATE_PREFIXES = ("hover:", "focus:", "focus-visible:", "active:", "group-hover:", "peer-hover:")

def is_interactive(tag: str, attrs: dict) -> bool:
    tag = tag.lower()
    role = attrs.get("role", "")
    if tag in ("button", "select", "textarea"):
        return True
    if tag == "input" and attrs.get("type", "text") not in ("hidden",):
        return True
    if tag == "a" and attrs.get("href", "").strip() not in ("", "#"):
        return True
    if role in ("button", "link", "tab", "menuitem", "option", "checkbox", "radio", "switch"):
        return True
    if attrs.get("onclick") or attrs.get("data-action") or attrs.get("tabindex"):
        return True
    return False


def extract_tailwind_states(html_path: str) -> dict:
    """
    Parse raw HTML text for class attributes on interactive elements.
    Returns { selector_hint: { "hover": [classes], "focus_visible": [classes], ... } }
    """
    text = Path(html_path).read_text(errors="replace")

    # Quick check: does this page use Tailwind state prefixes at all?
    uses_tailwind = bool(re.search(r'\b(?:hover|focus-visible|focus|active):[a-z]', text))
    if not uses_tailwind:
        return {"_tailwind_detected": False}

    results = {"_tailwind_detected": True, "elements": []}

    # Find all tags with class attributes — loose parse, good enough for extraction
    tag_pattern = re.compile(
        r'<(\w+)([^>]*?)>',
        re.DOTALL
    )
    attr_class = re.compile(r'class=["\']([^"\']*)["\']')
    attr_generic = re.compile(r'(\w[\w-]*)=["\']([^"\']*)["\']')

    seen_class_sets = set()  # deduplicate identical class sets

    for m in tag_pattern.finditer(text):
        tag = m.group(1)
        attrs_raw = m.group(2)

        # Parse all attributes
        attrs = {}
        for am in attr_generic.finditer(attrs_raw):
            attrs[am.group(1)] = am.group(2)

        if not is_interactive(tag, attrs):
            continue

        class_str = attrs.get("class", "")
        classes = class_str.split()

        # Collect state-prefixed classes
        state_classes = defaultdict(list)
        base_classes = []
        for cls in classes:
            matched = False
            for prefix in STATE_PREFIXES:
                if cls.startswith(prefix):
                    # Normalize group-hover: → hover:
                    key = prefix.rstrip(":").replace("group-", "").replace("peer-", "")
                    state_classes[key].append(cls)
                    matched = True
                    break
            if not matched:
                base_classes.append(cls)

        if not state_classes:
            continue

        # Deduplicate by state class fingerprint
        fingerprint = frozenset(c for cs in state_classes.values() for c in cs)
        if fingerprint in seen_class_sets:
            continue
        seen_class_sets.add(fingerprint)

        entry = {
            "tag": tag,
            "role": attrs.get("role", ""),
            "base_classes": base_classes[:10],  # first 10 for readability
            "states": dict(state_classes),
        }
        results["elements"].append(entry)

    return results


# ---------------------------------------------------------------------------
# Pass 2 — Playwright devtools state capture
# ---------------------------------------------------------------------------

INTERACTIVE_SELECTORS = [
    "button:not([disabled])",
    "a[href]:not([href='#']):not([href=''])",
    "[role='button']",
    "[role='tab']",
    "[role='menuitem']",
    "input:not([type='hidden'])",
    "select",
    "textarea",
]

STYLE_PROPS = [
    "backgroundColor",
    "color",
    "borderColor",
    "borderTopColor",
    "outlineColor",
    "boxShadow",
    "opacity",
    "textDecorationColor",
    "textDecorationLine",
    "transform",
]

JS_GET_STYLES = """
(el) => {
  const s = window.getComputedStyle(el);
  return {
    backgroundColor: s.backgroundColor,
    color: s.color,
    borderColor: s.borderTopColor,
    outlineColor: s.outlineColor,
    boxShadow: s.boxShadow,
    opacity: s.opacity,
    textDecorationColor: s.textDecorationColor,
    textDecorationLine: s.textDecorationLine,
    transform: s.transform,
  };
}
"""

def diff_styles(base: dict, state: dict) -> dict:
    return {k: v for k, v in state.items() if v != base.get(k)}


async def capture_devtools_states(url: str, output_dir: Path) -> dict:
    from playwright.async_api import async_playwright

    results = {"_tailwind_detected": False, "elements": []}
    seen_signatures = set()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1280, "height": 900})
        page = await context.new_page()

        try:
            await page.goto(url, wait_until="networkidle", timeout=30000)
        except Exception:
            await page.goto(url, wait_until="domcontentloaded", timeout=30000)

        await page.wait_for_timeout(1000)

        selector = ", ".join(INTERACTIVE_SELECTORS)
        elements = await page.query_selector_all(selector)

        for el in elements[:60]:  # cap at 60 to avoid very long runs
            try:
                tag = await el.evaluate("el => el.tagName.toLowerCase()")
                role = await el.get_attribute("role") or ""
                text_content = (await el.text_content() or "")[:40].strip()
                el_class = await el.get_attribute("class") or ""

                # Signature to deduplicate structurally identical elements
                sig_classes = frozenset(el_class.split()[:6])
                sig = (tag, role, sig_classes)
                if sig in seen_signatures:
                    continue
                seen_signatures.add(sig)

                # Scroll into view
                await el.scroll_into_view_if_needed()
                await page.wait_for_timeout(50)

                # Base styles (resting)
                base = await el.evaluate(JS_GET_STYLES)

                entry = {
                    "tag": tag,
                    "role": role,
                    "text": text_content,
                    "classes": el_class[:120],
                    "states": {},
                }

                # Hover
                try:
                    await el.hover(timeout=2000)
                    await page.wait_for_timeout(100)
                    hover_styles = await el.evaluate(JS_GET_STYLES)
                    delta = diff_styles(base, hover_styles)
                    if delta:
                        entry["states"]["hover"] = delta
                except Exception:
                    pass

                # Focus
                try:
                    await el.focus()
                    await page.wait_for_timeout(100)
                    focus_styles = await el.evaluate(JS_GET_STYLES)
                    delta = diff_styles(base, focus_styles)
                    if delta:
                        entry["states"]["focus_visible"] = delta
                except Exception:
                    pass

                # Active (mousedown)
                try:
                    box = await el.bounding_box()
                    if box:
                        cx = box["x"] + box["width"] / 2
                        cy = box["y"] + box["height"] / 2
                        await page.mouse.move(cx, cy)
                        await page.mouse.down()
                        await page.wait_for_timeout(80)
                        active_styles = await el.evaluate(JS_GET_STYLES)
                        await page.mouse.up()
                        delta = diff_styles(base, active_styles)
                        if delta:
                            entry["states"]["active"] = delta
                except Exception:
                    pass

                if entry["states"]:
                    results["elements"].append(entry)

            except Exception:
                continue

        await browser.close()

    return results


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    if len(sys.argv) < 5:
        print("Usage: playwright_hover_states.py <url> <page_html_path> <component_regions_json> <output_dir>")
        sys.exit(1)

    url = sys.argv[1]
    html_path = sys.argv[2]
    regions_path = sys.argv[3]
    output_dir = Path(sys.argv[4])
    output_dir.mkdir(parents=True, exist_ok=True)

    # Pass 1: Tailwind
    print("Pass 1: scanning HTML for Tailwind state classes...")
    tailwind_result = extract_tailwind_states(html_path)

    if tailwind_result.get("_tailwind_detected"):
        print(f"  Tailwind detected — found {len(tailwind_result.get('elements', []))} unique interactive element patterns")
        source = "tailwind"
        combined = tailwind_result
    else:
        print("  No Tailwind state classes found — running Playwright devtools pass...")
        combined = asyncio.run(capture_devtools_states(url, output_dir))
        source = "devtools"
        print(f"  Captured {len(combined.get('elements', []))} interactive elements with state deltas")

    combined["source"] = source
    combined["url"] = url

    # Write combined hover states file
    out_path = output_dir / "hover_states.json"
    out_path.write_text(json.dumps(combined, indent=2))
    print(f"\nWrote: {out_path}")

    # Also write per-component slices if regions JSON provided
    try:
        regions = json.loads(Path(regions_path).read_text())
    except Exception:
        regions = []

    # For Tailwind source: all elements are global — write same data for every component
    # For devtools source: filter elements whose bounding box overlaps the component region
    for region in regions:
        name = region.get("name", "unknown")
        comp_file = output_dir / f"hover_{name}.json"

        if source == "tailwind":
            comp_file.write_text(json.dumps(combined, indent=2))
        else:
            rx, ry = region.get("x", 0), region.get("y", 0)
            rw, rh = region.get("width", 9999), region.get("height", 9999)

            filtered_els = []
            for el in combined.get("elements", []):
                # No position data in devtools pass — include all for now
                filtered_els.append(el)

            comp_data = {
                "source": source,
                "url": url,
                "elements": filtered_els,
            }
            comp_file.write_text(json.dumps(comp_data, indent=2))

        print(f"  Wrote: {comp_file}")

    print("\nDone.")


if __name__ == "__main__":
    main()
