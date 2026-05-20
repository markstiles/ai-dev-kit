#!/usr/bin/env python3
"""
diff_viewports.py — compute responsive Tailwind v4 class strings from computed style diffs.

Given computed style trees at mobile (375), tablet (768), and desktop (1440),
produces a mapping of element paths → Tailwind class strings using:
  - base classes (mobile-first, no prefix)
  - md: classes (tablet overrides, ≥768px)
  - xl: classes (desktop overrides, ≥1280px — captured at 1440px for true full-desktop fidelity)

All values use arbitrary Tailwind [] syntax for precision — the downstream xmc-component
skill translates these to semantic token classes (bg-primary, text-foreground, etc.) via TOKEN_MAP.
Complex properties (gradients, box-shadow, clip-path) output as style={{}} entries.

Usage:
    python diff_viewports.py <computed_mobile.json> <computed_tablet.json> <computed_desktop.json> <output.json>
    (pass computed_desktop.json = the 1440px capture, not 1280px)
"""

import json
import sys
import re

mobile_path, tablet_path, desktop_path, output_path = sys.argv[1:]

with open(mobile_path) as f:
    mobile_tree = json.load(f)
with open(tablet_path) as f:
    tablet_tree = json.load(f)
with open(desktop_path) as f:
    desktop_tree = json.load(f)


# ── CSS value → Tailwind arbitrary class ──────────────────────────────────────

def is_empty(val):
    return not val or val in (
        "none", "normal", "auto", "0px", "0", "",
        "rgba(0, 0, 0, 0)", "rgb(0, 0, 0)", "transparent",
        "initial", "inherit", "unset",
    )

def rgb_to_hex(rgb_str):
    """Convert rgb(r, g, b) or rgba(r,g,b,a) to hex."""
    nums = re.findall(r"[\d.]+", rgb_str)
    if len(nums) >= 3:
        r, g, b = [int(float(n)) for n in nums[:3]]
        return f"#{r:02x}{g:02x}{b:02x}"
    return rgb_str

def normalize_color(val):
    """Normalize color values to hex where possible."""
    if val.startswith("rgb"):
        return rgb_to_hex(val)
    return val

def css_val_to_tailwind(prop, val, prefix=""):
    """Convert a single CSS property+value to a Tailwind class or style entry."""
    p = prefix  # "" | "md:" | "lg:"

    if is_empty(val):
        return None, None

    # Properties that always go to style={{}} (too complex for Tailwind arbitrary)
    STYLE_PROPS = {"backgroundImage", "transform", "transition", "animation", "content"}
    if prop in STYLE_PROPS or "gradient" in val or "url(" in val:
        return None, {prop: val}

    # Box shadow — Tailwind arbitrary works but needs _ for spaces
    if prop == "boxShadow" and val != "none":
        tw_val = val.replace(" ", "_")
        return f"{p}shadow-[{tw_val}]", None

    # Direct keyword mappings (no arbitrary needed)
    KEYWORD_MAP = {
        "display": {
            "flex": "flex", "inline-flex": "inline-flex", "grid": "grid",
            "inline-grid": "inline-grid", "block": "block", "inline-block": "inline-block",
            "inline": "inline", "none": "hidden", "table": "table",
        },
        "flexDirection": {"row": "flex-row", "column": "flex-col", "row-reverse": "flex-row-reverse", "column-reverse": "flex-col-reverse"},
        "flexWrap": {"wrap": "flex-wrap", "nowrap": "flex-nowrap", "wrap-reverse": "flex-wrap-reverse"},
        "alignItems": {"center": "items-center", "flex-start": "items-start", "flex-end": "items-end", "stretch": "items-stretch", "baseline": "items-baseline"},
        "justifyContent": {"center": "justify-center", "flex-start": "justify-start", "flex-end": "justify-end", "space-between": "justify-between", "space-around": "justify-around", "space-evenly": "justify-evenly"},
        "alignSelf": {"center": "self-center", "flex-start": "self-start", "flex-end": "self-end", "stretch": "self-stretch"},
        "position": {"relative": "relative", "absolute": "absolute", "fixed": "fixed", "sticky": "sticky", "static": "static"},
        "overflow": {"hidden": "overflow-hidden", "auto": "overflow-auto", "scroll": "overflow-scroll", "visible": "overflow-visible"},
        "overflowX": {"hidden": "overflow-x-hidden", "auto": "overflow-x-auto"},
        "overflowY": {"hidden": "overflow-y-hidden", "auto": "overflow-y-auto", "scroll": "overflow-y-scroll"},
        "textAlign": {"center": "text-center", "left": "text-left", "right": "text-right", "justify": "text-justify"},
        "textDecoration": {"underline": "underline", "none": "no-underline", "line-through": "line-through"},
        "textTransform": {"uppercase": "uppercase", "lowercase": "lowercase", "capitalize": "capitalize", "none": "normal-case"},
        "whiteSpace": {"nowrap": "whitespace-nowrap", "normal": "whitespace-normal", "pre": "whitespace-pre"},
        "cursor": {"pointer": "cursor-pointer", "default": "cursor-default", "not-allowed": "cursor-not-allowed"},
        "pointerEvents": {"none": "pointer-events-none", "auto": "pointer-events-auto"},
        "listStyleType": {"none": "list-none"},
        "objectFit": {"cover": "object-cover", "contain": "object-contain", "fill": "object-fill"},
        "fontStyle": {"italic": "italic", "normal": "not-italic"},
        "userSelect": {"none": "select-none"},
    }

    if prop in KEYWORD_MAP and val in KEYWORD_MAP[prop]:
        kw = KEYWORD_MAP[prop][val]
        return f"{p}{kw}", None

    # Arbitrary value mappings
    ARBITRARY_MAP = {
        "fontSize":     lambda v: f"{p}text-[{v}]",
        "fontWeight":   lambda v: f"{p}font-[{v}]",
        "lineHeight":   lambda v: f"{p}leading-[{v}]",
        "letterSpacing": lambda v: f"{p}tracking-[{v}]",
        "color":        lambda v: f"{p}text-[{normalize_color(v)}]",
        "backgroundColor": lambda v: f"{p}bg-[{normalize_color(v)}]",
        "padding":      lambda v: f"{p}p-[{v}]",
        "paddingTop":   lambda v: f"{p}pt-[{v}]",
        "paddingRight": lambda v: f"{p}pr-[{v}]",
        "paddingBottom": lambda v: f"{p}pb-[{v}]",
        "paddingLeft":  lambda v: f"{p}pl-[{v}]",
        "margin":       lambda v: f"{p}m-[{v}]",
        "marginTop":    lambda v: f"{p}mt-[{v}]",
        "marginRight":  lambda v: f"{p}mr-[{v}]",
        "marginBottom": lambda v: f"{p}mb-[{v}]",
        "marginLeft":   lambda v: f"{p}ml-[{v}]",
        "gap":          lambda v: f"{p}gap-[{v}]",
        "rowGap":       lambda v: f"{p}gap-y-[{v}]",
        "columnGap":    lambda v: f"{p}gap-x-[{v}]",
        "borderRadius": lambda v: f"{p}rounded-[{v}]",
        "borderTopLeftRadius":     lambda v: f"{p}rounded-tl-[{v}]",
        "borderTopRightRadius":    lambda v: f"{p}rounded-tr-[{v}]",
        "borderBottomLeftRadius":  lambda v: f"{p}rounded-bl-[{v}]",
        "borderBottomRightRadius": lambda v: f"{p}rounded-br-[{v}]",
        "borderWidth":  lambda v: f"{p}border-[{v}]",
        "borderColor":  lambda v: f"{p}border-[{normalize_color(v)}]",
        "width":        lambda v: f"{p}w-[{v}]",
        "height":       lambda v: f"{p}h-[{v}]",
        "maxWidth":     lambda v: f"{p}max-w-[{v}]",
        "minWidth":     lambda v: f"{p}min-w-[{v}]",
        "maxHeight":    lambda v: f"{p}max-h-[{v}]",
        "minHeight":    lambda v: f"{p}min-h-[{v}]",
        "top":          lambda v: f"{p}top-[{v}]",
        "right":        lambda v: f"{p}right-[{v}]",
        "bottom":       lambda v: f"{p}bottom-[{v}]",
        "left":         lambda v: f"{p}left-[{v}]",
        "zIndex":       lambda v: f"{p}z-[{v}]",
        "opacity":      lambda v: f"{p}opacity-[{v}]",
        "gridTemplateColumns": lambda v: f"{p}grid-cols-[{v.replace(' ', '_')}]",
        "gridTemplateRows":    lambda v: f"{p}grid-rows-[{v.replace(' ', '_')}]",
        "gridColumn":   lambda v: f"{p}col-[{v.replace(' ', '_')}]",
        "gridRow":      lambda v: f"{p}row-[{v.replace(' ', '_')}]",
        "aspectRatio":  lambda v: f"{p}aspect-[{v.replace('/', '_')}]",
        "flexGrow":     lambda v: f"{p}grow-[{v}]" if v != "0" else f"{p}grow-0",
        "flexShrink":   lambda v: f"{p}shrink-[{v}]" if v != "1" else None,
    }

    fn = ARBITRARY_MAP.get(prop)
    if fn:
        result = fn(val)
        return result, None

    return None, None


# ── Tree diffing ──────────────────────────────────────────────────────────────

def build_element_map(tree, path="root"):
    """Flatten the style tree into a dict keyed by element path."""
    result = {}
    if not tree:
        return result
    result[path] = tree.get("styles", {})
    for i, child in enumerate(tree.get("children") or []):
        tag = child.get("tag", "div")
        classes = child.get("classes", [])
        key = classes[0] if classes else f"{tag}[{i}]"
        child_path = f"{path}/{key}"
        result.update(build_element_map(child, child_path))
    return result


def generate_tailwind_for_element(base_styles, md_styles, lg_styles):
    """
    Given style dicts at 3 viewports, produce:
      - classes: list of Tailwind class strings
      - inlineStyles: dict of CSS properties for style={{}}
    """
    classes = []
    inline_styles = {}

    # Determine which props change across viewports
    all_props = set(base_styles) | set(md_styles) | set(lg_styles)

    for prop in sorted(all_props):
        base_val = base_styles.get(prop)
        md_val = md_styles.get(prop)
        lg_val = lg_styles.get(prop)

        # Skip if all same and not meaningful
        if base_val == md_val == lg_val:
            if base_val and not is_empty(base_val):
                tw, style = css_val_to_tailwind(prop, base_val, "")
                if tw:
                    classes.append(tw)
                if style:
                    inline_styles.update(style)
            continue

        # Base (mobile)
        if base_val and not is_empty(base_val):
            tw, style = css_val_to_tailwind(prop, base_val, "")
            if tw:
                classes.append(tw)
            if style:
                inline_styles[f"--base-{prop}"] = base_val  # annotate for awareness

        # md: override (≥768px)
        if md_val and md_val != base_val and not is_empty(md_val):
            tw, style = css_val_to_tailwind(prop, md_val, "md:")
            if tw:
                classes.append(tw)

        # xl: override (≥1280px — captured at 1440px)
        if lg_val and lg_val != md_val and not is_empty(lg_val):
            tw, style = css_val_to_tailwind(prop, lg_val, "xl:")
            if tw:
                classes.append(tw)

    return {"classes": classes, "inlineStyles": inline_styles}


def diff_trees(mobile_tree, tablet_tree, desktop_tree):
    mobile_map = build_element_map(mobile_tree)
    tablet_map = build_element_map(tablet_tree)
    desktop_map = build_element_map(desktop_tree)

    all_paths = set(mobile_map) | set(tablet_map) | set(desktop_map)
    result = {}
    for path in all_paths:
        result[path] = generate_tailwind_for_element(
            mobile_map.get(path, {}),
            tablet_map.get(path, {}),
            desktop_map.get(path, {}),
        )

    return result


# ── Main ─────────────────────────────────────────────────────────────────────

print("Computing responsive Tailwind diffs...")
diff = diff_trees(mobile_tree, tablet_tree, desktop_tree)

with open(output_path, "w") as f:
    json.dump(diff, f, indent=2)

total = len(diff)
with_responsive = sum(1 for v in diff.values() if any("md:" in c or "lg:" in c for c in v["classes"]))
print(f"Done. {total} elements analyzed, {with_responsive} have responsive overrides.")
print(f"Output: {output_path}")
