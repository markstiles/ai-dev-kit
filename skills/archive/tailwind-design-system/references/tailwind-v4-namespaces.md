# Tailwind CSS v4 — Theme Variable Namespaces

> Source: https://tailwindcss.com/docs/theme#theme-variable-namespaces

When generating or writing `@theme` blocks, always use tokens within one of these official namespaces. Using any other prefix will **not** generate utility classes.

## Namespace → Utility Class Mapping

| Namespace | Generated Utilities / Variants |
|---|---|
| `--color-*` | Color utilities: `bg-*`, `text-*`, `border-*`, `fill-*`, `stroke-*`, `ring-*`, etc. |
| `--font-*` | Font family utilities: `font-sans`, `font-mono`, etc. |
| `--text-*` | Font size utilities: `text-sm`, `text-xl`, etc. (also accepts `--text-*--line-height` companion) |
| `--font-weight-*` | Font weight utilities: `font-bold`, `font-semibold`, etc. |
| `--tracking-*` | Letter spacing utilities: `tracking-tight`, `tracking-wide`, etc. |
| `--leading-*` | Line height utilities: `leading-tight`, `leading-relaxed`, etc. |
| `--tab-size-*` | Tab size utilities: `tab-*` |
| `--breakpoint-*` | Responsive variants: `sm:*`, `md:*`, `lg:*`, etc. |
| `--container-*` | Container query variants (`@sm:*`) and max-width utilities (`max-w-md`) |
| `--spacing-*` | Spacing & sizing utilities: `p-*`, `m-*`, `gap-*`, `w-*`, `h-*`, `inset-*`, etc. |
| `--radius-*` | Border radius utilities: `rounded-sm`, `rounded-xl`, etc. |
| `--shadow-*` | Box shadow utilities: `shadow-md`, `shadow-lg`, etc. |
| `--inset-shadow-*` | Inset box shadow utilities: `inset-shadow-xs`, etc. |
| `--drop-shadow-*` | Drop shadow filter utilities: `drop-shadow-md`, etc. |
| `--blur-*` | Blur filter utilities: `blur-sm`, `blur-xl`, etc. |
| `--perspective-*` | Perspective utilities: `perspective-near`, etc. |
| `--zoom-*` | Zoom utilities: `zoom-*` |
| `--aspect-*` | Aspect ratio utilities: `aspect-video`, `aspect-square`, etc. |
| `--ease-*` | Transition timing utilities: `ease-in`, `ease-out`, `ease-in-out`, etc. |
| `--animate-*` | Animation utilities: `animate-spin`, `animate-pulse`, etc. (define `@keyframes` inside `@theme`) |

## Rules

- **Only these namespaces generate utility classes.** Custom variables outside these namespaces must be defined in `:root` or a plain CSS block — they will not produce utilities.
- **Namespace reset**: Use `--color-*: initial` (asterisk syntax) to wipe a full namespace before defining custom values.
- **`@theme inline`**: Use when a token references another CSS variable (e.g. `--font-sans: var(--font-inter)`). Without `inline`, the utility resolves at definition scope, not use scope.
- **`@theme static`**: Use when you always want all CSS variables emitted in the output, even if unused by a utility class.
- **Keyframes for animations**: Define `@keyframes` _inside_ `@theme` to tie them to an `--animate-*` token; define them _outside_ `@theme` to always include them regardless of usage.

## Common Mistakes

| Wrong | Correct |
|---|---|
| `--vxa-color-primary` (arbitrary prefix) | `--color-primary` |
| `--bg-primary` | `--color-primary` |
| `--size-*` | `--spacing-*` |
| `--border-radius-*` | `--radius-*` |
| `--font-size-*` | `--text-*` |
| `--letter-spacing-*` | `--tracking-*` |
| `--line-height-*` | `--leading-*` |
| `--box-shadow-*` | `--shadow-*` |
| `--transition-timing-*` | `--ease-*` |
