---
applyTo: "**"
figmaFileKey: "X17sXaB4iVZfB7I1Yj0KNX"
generatedDate: "2026-05-06"
---

# Typography Tokens

## Type Scale

Fluid utilities — single class, line-height included automatically via companion variable:

| Tailwind Class | Min Size | Max Size | Use For |
|---|---|---|---|
| text-heading-a-fluid | 2.5rem | 3.5rem | H1, hero headings |
| text-heading-b-fluid | 2rem | 2.75rem | H2 headings |
| text-heading-c-fluid | 1.5rem | 2rem | H3 headings |
| text-body-lg-fluid | 1.25rem | 1.5rem | Lead / large body |
| text-body-base-fluid | 1rem | 1.25rem | Standard body text |
| text-body-sm-fluid | 0.875rem | 1rem | Small text, labels, captions |

## Line Height

| Token | Value |
|---|---|
| line-height-10xl | 7rem |
| line-height-2xl | 2.75rem |
| line-height-2xs | 0.875rem |
| line-height-3xl | 3rem |
| line-height-4xl | 3.5rem |
| line-height-5xl | 4rem |
| line-height-6xl | 4.5rem |
| line-height-7xl | 5.25rem |
| line-height-8xl | 6rem |
| line-height-9xl | 6.5rem |
| line-height-base | 1.75rem |
| line-height-lg | 2rem |
| line-height-sm | 1.375rem |
| line-height-xl | 2.25rem |
| line-height-xs | 1.125rem |

## Font Families

| Role | CSS Variable | Tailwind Class |
|---|---|---|
| accent | --vxa-font-family-accent | font-accent |
| body | --vxa-font-family-body | font-body |
| heading | --vxa-font-family-heading | font-heading |
| informational | --vxa-font-family-informational | font-informational |

## Font Weights

| Token | Value |
|---|---|
| font-weight-black | 900 |
| font-weight-bold | 700 |
| font-weight-extrabold | 800 |
| font-weight-extralight | 200 |
| font-weight-light | 300 |
| font-weight-medium | 500 |
| font-weight-normal | 400 |
| font-weight-semibold | 600 |
| font-weight-thin | 100 |

## Letter Spacing

| Token | Value |
|---|---|
| letter-spacing-normal | 0 |
| letter-spacing-tight | -0.025rem |
| letter-spacing-tighter | -0.05rem |
| letter-spacing-wide | 0.025rem |
| letter-spacing-wider | 0.05rem |
| letter-spacing-widest | 0.1rem |

## Usage
Use the **single-class** fluid pattern for all text sizing — never use bare `text-sm`, `text-xl`, or the old `text-vxa-*` utilities. Each fluid class includes its line-height automatically via the Tailwind v4 companion variable pattern — do NOT add a separate `leading-*` class.
Do not stack manual breakpoint overrides; the `clamp()` values handle scaling continuously between `sm` (44rem) and `xl` (80rem) breakpoints.

## Fluid Typography

Use the single-class pattern for all text sizing — line-height is included automatically:
```html
<h1 class="text-heading-a-fluid">...</h1>
<p class="text-body-base-fluid">...</p>
```

Available fluid utilities:
| Tailwind Class | Min Size | Max Size | Use For |
|---|---|---|---|
| text-heading-a-fluid | 2.5rem | 3.5rem | H1, hero headings |
| text-heading-b-fluid | 2rem | 2.75rem | H2 headings |
| text-heading-c-fluid | 1.5rem | 2rem | H3 headings |
| text-body-lg-fluid | 1.25rem | 1.5rem | Lead / large body |
| text-body-base-fluid | 1rem | 1.25rem | Standard body text |
| text-body-sm-fluid | 0.875rem | 1rem | Small text, labels, captions |
