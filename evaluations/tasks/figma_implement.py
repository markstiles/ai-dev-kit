"""
Task: Implement Figma Design
Agent: Development → figma-implement-design skill

A good run produces:
  - Component TSX using exact design token values (no arbitrary colors/spacing)
  - Tailwind classes mapped from Figma Auto Layout / padding / color
  - Correct responsive behavior matching Figma breakpoints
  - No inline styles
"""

AGENT = "Development"

DATASET = [
    {
        "inputs": {
            "task": (
                "Implement the Figma design for the HeroSection component using node 16330:12811 "
                "from the VXA Master Figma file (key X17sXaB4iVZfB7I1Yj0KNX). "
                "The design shows a full-width hero with a background image, centered text, "
                "and a primary CTA button. Match the Figma padding, typography, and colors exactly."
            )
        },
        "outputs": (
            "Implemented HeroSection.tsx using project tailwind token classes, bg-primary / "
            "text-primary-foreground color tokens, and p-* spacing from the design token scale. "
            "No arbitrary hex values or hardcoded px spacing. Responsive at md: and xl: breakpoints."
        ),
    },
    {
        "inputs": {
            "task": (
                "The CardGrid component needs its Figma styles applied. "
                "The Figma design shows a 3-column grid on desktop, 1-column on mobile, "
                "with gap-6 between cards. Cards have rounded-lg corners, a shadow, and "
                "the card background uses color-card. Update the component to match."
            )
        },
        "outputs": (
            "Updated CardGrid.tsx with grid grid-cols-1 md:grid-cols-3, gap-6, "
            "rounded-lg, bg-card text-card-foreground. No inline styles. "
            "All spacing values from the design token scale."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "uses_design_tokens",
        "Response must use CSS variable-backed Tailwind classes from the VXA design token system "
        "(e.g. bg-primary, text-vxa-base, p-4, rounded-lg). "
        "Using arbitrary values like bg-[#ff0000] or text-[14px] or style={{}} is a failure.",
    ),
    (
        "no_inline_styles",
        "Response must not include any inline style={{}} attributes in JSX. "
        "All styling must be done via Tailwind className strings.",
    ),
    (
        "responsive_classes",
        "Response must include responsive Tailwind prefixes (md:, lg:, xl:) where the Figma "
        "design shows different layouts at different breakpoints. "
        "A component with no responsive classes when the design has multiple breakpoints is a failure.",
    ),
    (
        "figma_referenced",
        "Response must reference specific Figma node IDs, component names, or design values "
        "from the design context. A response that ignores the Figma spec and guesses styles is a failure.",
    ),
]
