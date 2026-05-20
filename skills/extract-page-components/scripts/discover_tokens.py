"""
Design token discovery from computed styles.

Analyzes computed_desktop.json (+ mobile/tablet) to find:
- Color patterns → semantic token candidates (primary, background, foreground, border, etc.)
- Spacing patterns → confirm Tailwind 4px base scale or custom scale
- Typography patterns → font sizes, weights, families
- Border radius patterns → radius tokens

Outputs token_map.json:
{
  "colors": {
    "#1a2b3c": { "token": "--primary", "tailwind": "bg-primary / text-primary", "confidence": "high", "role": "primary action color" },
    "#ffffff": { "token": "--background", "tailwind": "bg-background", "confidence": "high", "role": "page background" },
    ...
  },
  "spacing": {
    "base_unit": 4,
    "uses_tailwind_scale": true,
    "common_values": [4, 8, 12, 16, 24, 32, 48, 64]
  },
  "typography": {
    "families": ["Inter", "sans-serif"],
    "sizes": [12, 14, 16, 18, 24, 32, 48],
    "weights": [400, 500, 700]
  },
  "radius": {
    "base": 4,
    "uses_tailwind_scale": true
  }
}
"""

import json
import sys
import re
from collections import Counter, defaultdict
from pathlib import Path


def parse_color(value):
    """Normalize a CSS color value to hex. Returns None if not a solid color."""
    if not value or value in ('transparent', 'initial', 'inherit', 'none', 'currentcolor', 'currentColor'):
        return None
    value = value.strip().lower()

    # Already hex
    if re.match(r'^#[0-9a-f]{3,8}$', value):
        if len(value) == 4:  # #rgb → #rrggbb
            return '#' + ''.join(c*2 for c in value[1:])
        return value[:7]  # truncate alpha

    # rgb(r, g, b) or rgba(r, g, b, a)
    m = re.match(r'rgba?\((\d+),\s*(\d+),\s*(\d+)', value)
    if m:
        r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
        return '#{:02x}{:02x}{:02x}'.format(r, g, b)

    return None


def parse_px(value):
    """Extract a pixel number from a CSS value like '16px'. Returns None if not px."""
    if not value:
        return None
    m = re.match(r'^(\d+(?:\.\d+)?)px$', str(value).strip())
    if m:
        return float(m.group(1))
    return None


def walk_computed(node, color_counter, spacing_values, font_families, font_sizes, font_weights, radius_values, depth=0):
    """Recursively walk a computed style tree node."""
    if not isinstance(node, dict):
        return

    styles = node.get('computedStyle') or node.get('styles', {})

    color_props = ['backgroundColor', 'color', 'borderTopColor', 'borderBottomColor',
                   'borderLeftColor', 'borderRightColor', 'outlineColor', 'fill', 'stroke']
    for prop in color_props:
        val = styles.get(prop)
        color = parse_color(val)
        if color and color != '#000000' or (color == '#000000' and prop == 'color'):
            color_counter[color] += 1

    spacing_props = ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight',
                     'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
                     'gap', 'rowGap', 'columnGap']
    for prop in spacing_props:
        val = parse_px(styles.get(prop))
        if val is not None and val > 0:
            spacing_values.append(val)

    ff = styles.get('fontFamily', '')
    if ff:
        # Get first font family name
        first = ff.split(',')[0].strip().strip('"\'')
        if first and first not in ('inherit', 'initial'):
            font_families[first] += 1

    fs = parse_px(styles.get('fontSize'))
    if fs:
        font_sizes.append(fs)

    fw = styles.get('fontWeight')
    if fw and fw.isdigit():
        font_weights.append(int(fw))

    rad_props = ['borderTopLeftRadius', 'borderTopRightRadius',
                 'borderBottomLeftRadius', 'borderBottomRightRadius']
    for prop in rad_props:
        val = parse_px(styles.get(prop))
        if val is not None and val > 0:
            radius_values.append(val)

    for child in node.get('children', []):
        walk_computed(child, color_counter, spacing_values, font_families, font_sizes, font_weights, radius_values, depth + 1)


def detect_base_unit(values):
    """Detect if spacing values are multiples of a base unit (4px most common)."""
    if not values:
        return 4, True

    counter = Counter(round(v) for v in values if v > 0)
    candidates = [4, 8, 2]

    for base in candidates:
        on_grid = sum(count for val, count in counter.items() if val % base == 0)
        total = sum(counter.values())
        if on_grid / total > 0.85:
            return base, True

    return 4, False


def classify_colors(color_counter, total_nodes):
    """
    Attempt to assign semantic roles to the most frequent colors.
    Uses heuristics: lightness, frequency, common patterns.
    """
    if not color_counter:
        return {}

    def hex_to_rgb(h):
        h = h.lstrip('#')
        return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

    def luminance(hex_color):
        r, g, b = hex_to_rgb(hex_color)
        return 0.299 * r + 0.587 * g + 0.114 * b

    def is_near_white(hex_color, threshold=240):
        r, g, b = hex_to_rgb(hex_color)
        return r > threshold and g > threshold and b > threshold

    def is_near_black(hex_color, threshold=30):
        r, g, b = hex_to_rgb(hex_color)
        return r < threshold and g < threshold and b < threshold

    def is_neutral(hex_color, tolerance=15):
        r, g, b = hex_to_rgb(hex_color)
        return max(r, g, b) - min(r, g, b) < tolerance

    result = {}
    sorted_colors = color_counter.most_common(30)

    assigned = set()

    # Pass 1: near-white → background
    for color, count in sorted_colors:
        if is_near_white(color) and '--background' not in assigned:
            result[color] = {'token': '--background', 'tailwind': 'bg-background', 'confidence': 'high', 'role': 'page/section background'}
            assigned.add('--background')

    # Pass 2: near-black → foreground
    for color, count in sorted_colors:
        if is_near_black(color) and '--foreground' not in assigned:
            result[color] = {'token': '--foreground', 'tailwind': 'text-foreground', 'confidence': 'high', 'role': 'primary text color'}
            assigned.add('--foreground')

    # Pass 3: neutral mid-tones → muted / secondary / border
    neutrals = [(c, n) for c, n in sorted_colors if is_neutral(c) and c not in result
                and not is_near_white(c) and not is_near_black(c)]

    light_neutrals = [(c, n) for c, n in neutrals if luminance(c) > 180]
    dark_neutrals = [(c, n) for c, n in neutrals if luminance(c) <= 180]

    for color, count in light_neutrals[:2]:
        token = '--secondary' if '--secondary' not in assigned else '--muted'
        if token not in assigned:
            result[color] = {'token': token, 'tailwind': f'bg-{token.lstrip("-")}', 'confidence': 'medium', 'role': 'secondary background / muted surface'}
            assigned.add(token)

    for color, count in dark_neutrals[:1]:
        if '--border' not in assigned:
            result[color] = {'token': '--border', 'tailwind': 'border-border', 'confidence': 'medium', 'role': 'border / divider'}
            assigned.add('--border')

    # Pass 4: saturated colors → primary / accent
    saturated = [(c, n) for c, n in sorted_colors if not is_neutral(c) and c not in result
                 and not is_near_white(c) and not is_near_black(c)]

    for color, count in sorted(saturated, key=lambda x: x[1], reverse=True)[:3]:
        lum = luminance(color)
        if '--primary' not in assigned and lum < 180:
            result[color] = {'token': '--primary', 'tailwind': 'bg-primary / text-primary', 'confidence': 'medium', 'role': 'primary brand / action color'}
            assigned.add('--primary')
        elif '--accent' not in assigned:
            result[color] = {'token': '--accent', 'tailwind': 'bg-accent', 'confidence': 'low', 'role': 'accent / highlight color'}
            assigned.add('--accent')

    # Remaining frequent colors — flag as unknown brand colors
    for color, count in sorted_colors:
        if color not in result and count > 3:
            result[color] = {'token': None, 'tailwind': f'bg-[{color}]', 'confidence': 'unknown', 'role': 'frequent color — review manually'}

    return result


def main():
    if len(sys.argv) < 3:
        print("Usage: discover_tokens.py <computed_desktop.json> <output_token_map.json> [computed_mobile.json] [computed_tablet.json]")
        sys.exit(1)

    desktop_path = sys.argv[1]
    output_path = sys.argv[2]
    extra_paths = sys.argv[3:]

    color_counter = Counter()
    spacing_values = []
    font_families = Counter()
    font_sizes = []
    font_weights = []
    radius_values = []

    for path in [desktop_path] + extra_paths:
        try:
            data = json.loads(Path(path).read_text())
            walk_computed(data, color_counter, spacing_values, font_families,
                         font_sizes, font_weights, radius_values)
        except Exception as e:
            print(f"Warning: could not read {path}: {e}", file=sys.stderr)

    total_nodes = sum(color_counter.values())

    # Spacing analysis
    base_unit, uses_tailwind = detect_base_unit(spacing_values)
    spacing_counter = Counter(round(v) for v in spacing_values if v > 0)
    common_spacing = [val for val, _ in spacing_counter.most_common(12)]

    # Typography analysis
    size_counter = Counter(round(v) for v in font_sizes)
    common_sizes = sorted([s for s, _ in size_counter.most_common(10)])
    weight_counter = Counter(font_weights)
    common_weights = sorted(set(font_weights))
    top_families = [f for f, _ in font_families.most_common(3)]

    # Radius analysis
    radius_counter = Counter(round(v) for v in radius_values)
    most_common_radius = radius_counter.most_common(1)
    base_radius = most_common_radius[0][0] if most_common_radius else 4

    # Color classification
    color_map = classify_colors(color_counter, total_nodes)

    token_map = {
        "colors": color_map,
        "spacing": {
            "base_unit": base_unit,
            "uses_tailwind_scale": uses_tailwind,
            "common_values": sorted(common_spacing),
            "note": "Tailwind default scale (multiples of 4px)" if uses_tailwind else f"Custom scale — base unit appears to be {base_unit}px"
        },
        "typography": {
            "families": top_families,
            "sizes": common_sizes,
            "weights": common_weights
        },
        "radius": {
            "base": base_radius,
            "uses_tailwind_scale": base_radius in (2, 4, 6, 8)
        },
        "raw_color_frequency": dict(color_counter.most_common(20))
    }

    Path(output_path).write_text(json.dumps(token_map, indent=2))

    print(f"\n✅ Token discovery complete")
    print(f"   Colors analyzed: {len(color_counter)} unique values")
    print(f"   Semantic mappings found: {sum(1 for v in color_map.values() if v['token'])}")
    print(f"   Spacing base unit: {base_unit}px ({'Tailwind default scale' if uses_tailwind else 'custom'})")
    print(f"   Font families: {', '.join(top_families) or 'unknown'}")
    print(f"   Border radius base: {base_radius}px")
    print(f"\nColor token candidates:")
    for hex_val, info in color_map.items():
        if info['token']:
            print(f"   {hex_val}  →  {info['token']}  ({info['role']}, confidence: {info['confidence']})")


if __name__ == '__main__':
    main()
