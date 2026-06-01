# VXA Core Rules

Critical coding rules that apply to every VXA component, regardless of which skill or workflow produced it. Both `jira-ticket-developer` and `figma-developer` reference this file.

For full component pattern examples, read [vxa-patterns.md](vxa-patterns.md).
For accessibility and performance checklists, read [accessibility-performance.md](../design/accessibility-performance.md).

---

## Typography

Use the project's typography classes from `typography.instructions.md` for all text sizing. Never use bare `text-sm`, `text-xl`, or other non-project Tailwind text classes. Only add a separate `leading-*` class if the typography class does not include a line-height (check the generated docs).

```tsx
// ✅ Use classes listed in typography.instructions.md
className="text-heading-a font-semibold"   // hero heading
className="text-heading-b font-semibold"   // section heading
className="text-body-lg"                   // lead text
className="text-body-base"                 // body
className="text-body-sm"                   // small / captions

// ❌
className="text-4xl text-xl text-sm"
className="text-heading-a leading-tight"   // leading-* not needed if already included
```

## Structure

Every component section root needs `@container`. Width constraints use design system values, not arbitrary ones.

```tsx
className="@container relative w-full"           // section root
className="max-w-480 mx-auto"                    // full-width container
className="max-w-300"                            // text/content block
className="max-w-226"                            // narrow content
className="rounded-default"                      // border radius (not rounded-lg, not rounded-[8px])
```

## Color Schemes

Use `getColorClassNamesCva(colorScheme)` for themed sections — never manually compose `bg-primary text-primary-foreground` pairs. Colors come from the VXA token system, not raw hex or Tailwind palette classes.

```tsx
import { getColorClassNamesCva } from '@/lib/utils/colorSchemeCva';
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
// then: className={cn('@container w-full', bgClass, textClass)}
```

## Sitecore Field Rendering

All editable content must use Content SDK components — not plain HTML or next/image. This is what enables Experience Editor.

```tsx
import { Text, RichText, Image as SitecoreImage, Link as SitecoreLink } from '@sitecore-content-sdk/nextjs';
import { ImageWrapper } from '@/components/vxa/image/ImageWrapper';
import { ButtonBase } from '@/components/vxa/button/VXAButton';

// Gate optional fields: show when value exists OR in editing mode
{(!!fields.description?.value || isPageEditing) && (
  <Text tag="p" field={fields.description} className="text-body-lg-fluid" />
)}
```

## Never Import from `@sitecore-jss/*`

All imports are from `@sitecore-content-sdk/nextjs`. The `@sitecore-jss/*` packages were removed in Content SDK 1.0.0.

## `use client` Only When Needed

Add `"use client"` only if the component uses `useState`, `useEffect`, browser APIs, or event handlers. Server components are the default. `useSitecore()` works in server components in this project.

---

## Sitecore Field Type Inference

When working from visual specs, Figma designs, or descriptions, infer field types from content:

- Plain text, headings, labels → `Field<string>` (rendered with `<Text>`)
- Formatted/HTML content → `RichTextField` (rendered with `<RichText>`)
- Photos, icons, hero images → `ImageField` (rendered with `<SitecoreImage>` or `<ImageWrapper>`)
- CTAs, nav links, button links → `LinkField` (rendered with `<ButtonBase>` or `<SitecoreLink>`)

Infer rendering params from behavioral or visual controls (color scheme, layout orientation, column count) — these are `params`, not `fields`.

---

## Accessibility Flags

Flag these as **blocking** issues (do not complete the component without addressing):
- Missing `alt` text on images (or `alt=""` for decorative images)
- Interactive elements without accessible labels (`aria-label` or visible text)
- Heading hierarchy violations (skipping levels, e.g. `h1` → `h4`)
- Color as the only differentiator (errors, states, links)
- Form inputs without associated `<label>` elements
- Focus not visible on keyboard navigation

Flag these as **warnings** (note in your report, ask if user wants to fix):
- Missing `aria-expanded` on accordion/disclosure triggers
- Carousel/slider without pause control (WCAG 2.2.2)
- Low color contrast (check against 4.5:1 for normal text, 3:1 for large text)
- `transition-all` (hurts users with `prefers-reduced-motion`)
- Missing `lang` attribute implications for dynamic content

For detail on patterns and remediation, read [accessibility-performance.md](../design/accessibility-performance.md).

---

## Performance Flags

Flag these as **blocking**:
- `<img>` tag used instead of `<ImageWrapper>` (no optimization, causes CLS)
- Missing `priority` on above-the-fold images
- Client components wrapping large static subtrees unnecessarily

Flag these as **warnings**:
- Unguarded `useEffect` with no cleanup (memory leaks)
- `React.memo` missing on list items rendered at scale
- Dynamic imports not used for heavy components (video players, charts)
- `transition-all` (renders all CSS properties unnecessarily)

---

## Final Checklist Before Marking Complete

Before handing back to the development agent or reporting done:

- [ ] All files created: props, main export, default variant, mock, story
- [ ] Registered in `component-map.ts`
- [ ] tailwind text utilities `text-{name}` without line-heights included require separate `leading-*`
- [ ] `@container` on section root
- [ ] `getColorClassNamesCva` used for color-schemed sections
- [ ] Content SDK components used for all Sitecore fields
- [ ] Optional fields gated with `!!field?.value || isPageEditing`
- [ ] `NoDataFallback` returned when `!fields`
- [ ] No blocking accessibility issues
- [ ] Mock data uses realistic content (not Lorem ipsum)
- [ ] Storybook story renders without errors
