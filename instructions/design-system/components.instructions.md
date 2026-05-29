---
applyTo: "headapps/nextjs-content-sdk/src/components/vxa/**"
figmaFileKey: "X17sXaB4iVZfB7I1Yj0KNX"
generatedDate: "2026-04-30"
---

# Component Rules

These rules govern the construction of VXA components in this project. They reflect the patterns already in use under `headapps/nextjs-content-sdk/src/components/vxa/`.

## Stack

- **React 18** with **Next.js (App+Pages router)**, **TypeScript**, **Tailwind CSS v4** (`@theme inline` + `@utility`)
- **Radix UI** primitives (`@radix-ui/react-*`) for unstyled accessible behavior
- **`class-variance-authority`** (cva) for variant matrices
- **`clsx` + `tailwind-merge`** combined as `cn` from `@/lib/utils`
- **Sitecore JSS** (`@sitecore-content-sdk/nextjs`) for field rendering

## Folder Layout

Two distinct tiers — never mix them:

| Tier | Location | Purpose |
|---|---|---|
| **UI primitives** | `src/components/vxa/ui/` | Headless ShadCN-style primitives (Button, Card, Input, Badge, etc.). Source of truth for design system rendering. Mapped from Figma via Code Connect. |
| **VXA components** | `src/components/vxa/{kebab-name}/` | Sitecore-renderable components composed FROM the primitives. Contain `*.tsx`, `props.ts`, `mock.ts`, `*.stories.tsx`, variants, etc. per the `nextjs-file-*` instruction files. |

Always compose UI primitives — never re-implement Button, Card, Badge, etc. inside a VXA component.

## Imports

```ts
import * as React from 'react';
import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';
import { Button } from '@/components/vxa/ui/button';
```

- Use `@/` alias for `src/`. Never use long relative paths (`../../../`).
- Group imports: external packages → `@radix-ui/*` → `@/lib` → `@/components` → relative.

## Primitive Construction Pattern (`src/components/vxa/ui/*`)

```tsx
const xxxVariants = cva(
  'base-classes-go-here',
  {
    variants: {
      variant: { default: '...', secondary: '...', destructive: '...' },
      size:    { default: '...', sm: '...', lg: '...' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

const Xxx = React.forwardRef<HTMLElement, Props & VariantProps<typeof xxxVariants>>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp ref={ref} className={cn(xxxVariants({ variant, size, className }))} {...props} />;
  }
);
Xxx.displayName = 'Xxx';

export { Xxx, xxxVariants };
```

Rules:
- Always `forwardRef` so primitives can be composed with Radix.
- Always accept and merge a `className` prop using `cn(...)`.
- Support `asChild` via `@radix-ui/react-slot` for any primitive that may need to render as a different element.
- Export both the component **and** the cva `xxxVariants` function (for reuse by composers).

## Tokenized Styling — Required

All visual values must come from the design tokens defined in:

- [colors.instructions.md](./colors.instructions.md)
- [spacing.instructions.md](./spacing.instructions.md)
- [typography.instructions.md](./typography.instructions.md)

### Color

Use semantic Tailwind classes that map to CSS variables, never raw hex / arbitrary values:

```tsx
// Good
className="bg-primary text-primary-foreground hover:bg-primary-hover"

// Forbidden
className="bg-[#dc2626] text-white"
```

### Spacing & sizing

Use the numeric Tailwind scale (`p-4`, `gap-6`, `m-8`) or the named tokens (`p-sm`, `gap-md`).
Avoid arbitrary `[123px]` values — every spacing in Figma maps to a token.

### Border radius

Default to `rounded-default` (4px). Use `rounded-md` / `rounded-lg` / `rounded-2xl` etc. only when Figma specifies. Never `rounded-[6px]`.

### Typography

ALWAYS use the two-class fluid pattern — apply the size class and its paired line-height class together:

```tsx
className="text-heading-a-fluid leading-heading-a font-semibold"   // hero heading
className="text-heading-b-fluid leading-heading-b font-semibold"   // section heading
className="text-body-base-fluid leading-body-base"                 // body
className="text-body-sm-fluid leading-body-sm"                     // captions
```

Forbidden:
- Plain Tailwind `text-sm`, `text-2xl` etc. on visible content
- `text-vxa-*` classes (removed — use fluid pairs instead)
- Stacking manual breakpoint overrides (`md:text-3xl xl:text-5xl`) — the `clamp()` values already handle continuous scaling

Font family: use `font-heading`, `font-body`, `font-accent`, `font-informational`. The active font per role is supplied by `FontContext` (see `src/contexts/FontContext.tsx`).

## VXA Component Composition Pattern (`src/components/vxa/{name}/*`)

A VXA component is a Sitecore rendering. Each folder must follow the file dictionary defined in [nextjs-file-dictionary.instructions.md](../nextjs-file-dictionary.instructions.md).

Quick reference (full rules in the per-file instruction files):

| File | Purpose | Reference |
|---|---|---|
| `index.tsx` | Variant dispatcher | [main-component](../nextjs-file-main-component.instructions.md) |
| `props.ts` | Props + Sitecore field types | [props](../nextjs-file-props.instructions.md) |
| `mock.ts` | Local mock data | [mock](../nextjs-file-mock.instructions.md) |
| `mockGraphQL.ts` | Mock GraphQL response | [mock-graphql](../nextjs-file-mock-graphql.instructions.md) |
| `*.stories.tsx` | Storybook story | [story](../nextjs-file-story.instructions.md) |
| `default.tsx` / `*Variant.tsx` | Variant implementation | [variant](../nextjs-file-variant.instructions.md) |
| `hooks.ts` | Component hooks | [hooks](../nextjs-file-hooks.instructions.md) |
| `utils.ts` | Component utilities | [utilities](../nextjs-file-utilities.instructions.md) |

A VXA component composes UI primitives with Sitecore field renderers:

```tsx
import { Field, Text, Image, Link } from '@sitecore-content-sdk/nextjs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/vxa/ui/card';
import { Button } from '@/components/vxa/ui/button';
import { cn } from '@/lib/utils';

export const PromoDefault = ({ fields, params }: PromoProps) => (
  <Card className={cn('overflow-hidden', params?.styles)}>
    <CardHeader>
      <CardTitle><Text field={fields.heading} /></CardTitle>
    </CardHeader>
    <CardContent>
      <Image field={fields.image} />
      <Button asChild variant="default"><Link field={fields.cta} /></Button>
    </CardContent>
  </Card>
);
```

## Field Rendering

- Always render Sitecore fields via `Text`, `RichText`, `Image`, `Link`, `Date`, etc. from `@sitecore-content-sdk/nextjs`.
- Never read `.value` directly for output — that breaks experience editor.
- For images, prefer `<NextImage>` from `@sitecore-content-sdk/nextjs` for responsive output.

## Data attributes & Editing

- Preserve any Sitecore-injected `data-*` attributes by spreading `...props` last.
- Wrap conditionally-rendered editor-only UI behind the `useSitecoreContext()` hook (see existing components for reference).

## Accessibility (baseline — see `accessibility.instructions.md`)

- Semantic HTML first (`<nav>`, `<button>`, `<h1>`–`<h6>`, `<dialog>`).
- All interactive elements must have an accessible name.
- Visible focus state via the design system's `focus-visible:ring-*` utilities (already baked into UI primitives).
- Decorative images: `alt=""`. Meaningful images: meaningful alt text from the Sitecore field.
- Respect `prefers-reduced-motion` for any animation.

## Forbidden patterns

- Raw hex / rgb / arbitrary color values
- Arbitrary spacing values (`p-[13px]`)
- `text-vxa-*` classes (removed — use `text-{name}-fluid` single-class instead)
- Plain Tailwind `text-{size}` on visible content
- Stacked manual breakpoint typography overrides (`md:text-3xl xl:text-5xl`)
- Re-implementing existing UI primitives inside a VXA component
- `dangerouslySetInnerHTML` (use `RichText` from Sitecore SDK)
- Importing a VXA component from another VXA component (compose primitives, not siblings)
- Using `next/image` directly when rendering a Sitecore image field — use `NextImage` from `@sitecore-content-sdk/nextjs`

## When in doubt

1. Look at an existing component in `src/components/vxa/ui/` for primitive patterns
2. Look at an existing component in `src/components/vxa/{name}/` for composition patterns
3. Confirm against the `nextjs-file-*` instruction files for file-specific rules
4. Confirm against the design token instruction files for visual values
