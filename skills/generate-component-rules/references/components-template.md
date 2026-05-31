**`components.instructions.md` structure:**

```markdown
---
applyTo: "headapps/nextjs-content-sdk/src/components/vxa/**"
figmaFileKey: "{fileKey}"
generatedDate: "{YYYY-MM-DD}"
---

# Component Conventions

## Available UI Primitives

List every component from `src/components/vxa/ui/` with:
- Component name and import path
- What Radix/shadcn primitive it wraps (if applicable)
- When to use it vs alternatives
- Key variants or props

Example entry:
### Button
`import { Button } from '@/components/vxa/ui/button'`
Wraps shadcn Button (Radix Slot). Variants: `default | destructive | outline | secondary | ghost | link`. Sizes: `default | sm | lg | icon`. Use for all interactive CTAs.

## CVA Conventions

Explain the `cva()` pattern with a real extracted example from the codebase.

## Token Usage Rules

Reference the three token docs:
- Colors: always use semantic token utilities from `colors.instructions.md`
- Spacing: always use tokens from `spacing.instructions.md`
- Typography: always use `text-{name}` classes from `typography.instructions.md`

## Dynamic Classes

Tailwind detects classes through plain-text scanning — never use string interpolation.
- ❌ `bg-${color}` — scanner never sees this; CSS will not be generated
- ✅ `cva()` variant maps — full static strings, scanner finds them
- ✅ `bg-[var(--color-primary)]` — static full string, safe for runtime color switching

## Accessibility

- Never use bare `outline-none` — always replace with `focus-visible:ring-2 focus-visible:ring-ring`
- Always pair `hover:*` with `focus-visible:*` equivalents
- Touch targets: use explicit `min-h-*`/`min-w-*` not padding alone
- Color contrast: always pair foreground/background token pairs (`bg-primary text-primary-foreground`)

## Anti-patterns

(Synthesize from the codebase scan — include patterns actually seen or likely to occur.)
```

