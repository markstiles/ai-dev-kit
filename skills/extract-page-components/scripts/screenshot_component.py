#!/usr/bin/env python3
"""
screenshot_component.py — crop a full-page screenshot to a component's bounding rect.

Also used to screenshot a localhost preview page for vision diff comparison.

Usage:
    # Crop from full-page screenshot
    python screenshot_component.py crop <full_screenshot.png> <x> <y> <width> <height> <output.png>

    # Screenshot a URL (for preview page capture)
    python screenshot_component.py capture <url> <output.png> [viewport_width]
"""

import sys
import os

try:
    from PIL import Image
except ImportError:
    os.system("pip install Pillow -q")
    from PIL import Image

mode = sys.argv[1]

if mode == "crop":
    src_path = sys.argv[2]
    x, y, w, h = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
    out_path = sys.argv[7]

    img = Image.open(src_path)
    # Add a small buffer for context
    buffer = 20
    x1 = max(0, x - buffer)
    y1 = max(0, y - buffer)
    x2 = min(img.width, x + w + buffer)
    y2 = min(img.height, y + h + buffer)
    cropped = img.crop((x1, y1, x2, y2))
    cropped.save(out_path)
    print(f"Cropped: {out_path} ({x2-x1}x{y2-y1}px)")

elif mode == "capture":
    url = sys.argv[2]
    out_path = sys.argv[3]
    viewport_width = int(sys.argv[4]) if len(sys.argv) > 4 else 1280

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        os.system("pip install playwright -q && python -m playwright install chromium -q")
        from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": viewport_width, "height": 900})
        page.goto(url, wait_until="networkidle", timeout=15000)
        page.wait_for_timeout(500)
        page.screenshot(path=out_path, full_page=True)
        browser.close()

    print(f"Captured: {out_path}")
