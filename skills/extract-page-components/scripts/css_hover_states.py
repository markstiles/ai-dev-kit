#!/usr/bin/env python3
"""
css_hover_states.py — extract :hover, :focus, :active, :disabled pseudo-class styles
from downloaded CSS files for a given set of component class names.

Usage:
    python css_hover_states.py <css_file_or_dir> <classes_json> <output.json>

    classes_json: JSON array of class names to look up, e.g. ["btn-primary", "nav-link"]

Output JSON format:
    {
      "btn-primary": {
        "hover": { "backgroundColor": "#xyz", "color": "#abc" },
        "focus": { "outline": "2px solid #xyz" },
        "active": { "opacity": "0.8" }
      }
    }
"""

import json
import os
import re
import sys

css_source = sys.argv[1]
classes_path = sys.argv[2]
output_path = sys.argv[3]

with open(classes_path) as f:
    class_names = json.load(f)

# Collect all CSS content
css_content = ""
if os.path.isdir(css_source):
    for fn in os.listdir(css_source):
        if fn.endswith(".css"):
            with open(os.path.join(css_source, fn)) as f:
                css_content += f.read() + "\n"
else:
    with open(css_source) as f:
        css_content = f.read()


def extract_pseudo_rules(css, class_name):
    """Extract all pseudo-class rules that apply to a class name."""
    pseudo_states = {}
    pseudo_names = ["hover", "focus", "focus-visible", "active", "disabled",
                    "focus-within", "checked", "placeholder"]

    for pseudo in pseudo_names:
        # Match: .classname:pseudo { ... } and variants like .parent .classname:pseudo
        patterns = [
            rf"\.{re.escape(class_name)}:{pseudo}\s*\{{([^}}]+)\}}",
            rf"\.{re.escape(class_name)}::{pseudo}\s*\{{([^}}]+)\}}",
            rf"\.[\w-]+\s+\.{re.escape(class_name)}:{pseudo}\s*\{{([^}}]+)\}}",
            rf"\.{re.escape(class_name)}\.[\w-]+:{pseudo}\s*\{{([^}}]+)\}}",
        ]

        combined_props = {}
        for pattern in patterns:
            for match in re.finditer(pattern, css, re.MULTILINE | re.IGNORECASE):
                block = match.group(1)
                for line in block.strip().split(";"):
                    line = line.strip()
                    if ":" not in line:
                        continue
                    prop_raw, _, val = line.partition(":")
                    prop_raw = prop_raw.strip()
                    val = val.strip()
                    if prop_raw and val:
                        # Convert kebab-case to camelCase
                        prop_camel = re.sub(r"-([a-z])", lambda m: m.group(1).upper(), prop_raw)
                        combined_props[prop_camel] = val

        if combined_props:
            pseudo_states[pseudo] = combined_props

    return pseudo_states


# Extract hover states for all class names
results = {}
for cls in class_names:
    pseudo_styles = extract_pseudo_rules(css_content, cls)
    if pseudo_styles:
        results[cls] = pseudo_styles

# Write output
with open(output_path, "w") as f:
    json.dump(results, f, indent=2)

found = sum(len(v) for v in results.values())
print(f"Found {found} pseudo-state rule sets across {len(results)} classes.")
print(f"Output: {output_path}")
