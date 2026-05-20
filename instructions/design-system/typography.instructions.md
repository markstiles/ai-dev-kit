---
applyTo: "**"
figmaFileKey: "X17sXaB4iVZfB7I1Yj0KNX"
generatedDate: "2026-05-06"
---

# Typography Tokens

## Type Scale

| Size | Value | VXA Class |
|---|---|---|
| 10xl | 5.5rem | text-vxa-10xl |
| 2xl | 2rem | text-vxa-2xl |
| 2xs | 0.75rem | text-vxa-2xs |
| 3xl | 2.25rem | text-vxa-3xl |
| 4xl | 2.5rem | text-vxa-4xl |
| 5xl | 3rem | text-vxa-5xl |
| 6xl | 3.5rem | text-vxa-6xl |
| 7xl | 4rem | text-vxa-7xl |
| 8xl | 4.5rem | text-vxa-8xl |
| 9xl | 5rem | text-vxa-9xl |
| base | 1.25rem | text-vxa-base |
| lg | 1.5rem | text-vxa-lg |
| sm | 1rem | text-vxa-sm |
| xl | 1.75rem | text-vxa-xl |
| xs | 0.875rem | text-vxa-xs |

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
Always use `text-vxa-*` classes for font sizing. Never use bare `text-sm`, `text-xl`.
The VXA utilities include responsive adjustments at `md:` and `xl:` — do not stack manual breakpoint overrides.
