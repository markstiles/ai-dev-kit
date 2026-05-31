# Next.js Component File Generation Guidelines
Components should always use TypeScript formatting and typing.  Below are the patterns and order that must be followed so that styling, theming, error handling, and Storybook integration are consistent across all components.

When generating Next.js components, the following guidelines must be adhered to for imports, styling, dictionary files, props files, mock files, variant files, main component files, and Storybook files.

## Import Statements
Import statements reference external objects that are used in the code. These external objects should be imported through import statements to allow a file to pass compilation. Imports may include the ComponentProps from core architecture, the defined props for the current object and any field types needed to define the fields uses in the current component object. Import statements should not be duplicated. Using them once is sufficient. If you're referencing multiple objects from the same source, group them into a single import statement with each object separated by a comma.

Fields defined in Jira should be mapped to Sitecore Content SDK field types. See the **Sitecore Content SDK Field Type Mapping Table** in [jira.instructions.md](../tools/jira.instructions.md) for the canonical mapping from Jira field types to SDK types, Layout Service format, and GraphQL format.

## Forbidden Imports

See the "Never Import from `@sitecore-jss/*`" rule in [vxa-core-rules.md](../global/vxa-core-rules.md). All imports must use `@sitecore-content-sdk/nextjs`.

## Sitecore Field Rendering Patterns

When rendering Sitecore fields in components, follow these patterns to ensure correct data display and avoid common pitfalls.

### DateField - Render Callback Pattern

**CRITICAL:** DateField requires a `render` callback function, NOT a `format` string prop. The `format` prop does not work and will render the raw ISO string.

**CRITICAL:** Always use `timeZone: 'UTC'` when formatting Sitecore date fields to prevent local timezone conversion. Sitecore stores dates as ISO strings with `Z` suffix (e.g., `"2026-03-09T00:00:00Z"`), and JavaScript's Date constructor converts these to local time by default, causing off-by-one-day bugs in timezones behind UTC.

### Example: DateField with Single Date (CORRECT)
```tsx
import { DateField } from '@sitecore-content-sdk/nextjs';
import { formatSitecoreDateUTC } from '@/lib/utils/date';

<DateField 
  field={fields.eventDate} 
  render={formatSitecoreDateUTC}
  editable={isPageEditing} 
/>
```

### Example: DateField with Date Range (CORRECT)
```tsx
import { DateField } from '@sitecore-content-sdk/nextjs';
import { formatSitecoreDateRangeUTC } from '@/lib/utils/date';

<DateField
  field={fields.startDate}
  render={(start) => formatSitecoreDateRangeUTC(start, fields.endDate?.value)}
  editable={isPageEditing}
/>
```

### Example: DateField with Custom Formatter (CORRECT)
```tsx
import { DateField } from '@sitecore-content-sdk/nextjs';

const formatCustomDate = (date: Date | string | undefined): string => {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    weekday: 'long',
    timeZone: 'UTC', // CRITICAL - prevents timezone conversion
  });
};

<DateField field={fields.eventDate} render={formatCustomDate} />
```

### Example: DateField Wrong Patterns (FORBIDDEN)
```tsx
// ❌ WRONG - format prop doesn't work
<DateField field={fields.eventDate} format="MMM d, yyyy" />

// ❌ WRONG - missing timeZone: 'UTC' causes off-by-one-day bugs
const formatDate = (date: Date | string | undefined): string => {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

// ❌ WRONG - manually formatting the date string instead of using DateField
<span>{fields.eventDate?.value}</span>
```

### Common Sitecore Field Components

| Field Type | Component | Usage Pattern |
|------------|-----------|---------------|
| **Text** | `<Text>` | `<Text field={fields.title} tag="h2" />` |
| **RichText** | `<RichText>` | `<RichText field={fields.body} />` |
| **Date** | `<DateField>` | `<DateField field={fields.date} render={formatSitecoreDateUTC} />` |
| **Image** | `<ImageWrapper>` | `<ImageWrapper field={fields.image} />` |
| **Link** | `<Link>` | `<Link field={fields.link}>Click here</Link>` |

**Rule:** Always use the Sitecore SDK field components. Never manually render field values unless you have a specific technical reason.

## Styling Requirements
When developing CSS class properties in code, implement responsive design with container queries. Also apply proper Tailwind classes based on design. These classes are mandatory unless a specific design requirement states otherwise. Here are some examples of mandatory and forbidden classes and how they would be defined.

### Example : Mandatory CSS Classes
```typescript
// Container queries - CRITICAL
className="@container"

// Typography - Use project text tokens from typography.instructions.md
// Token names are derived from Figma and vary per project — never assume a specific prefix
// Always consult the project's typography.instructions.md for the available text-* token names
className="text-{name} font-semibold"    // For headings — replace {name} with token from typography.instructions.md
className="text-{name}"                  // For body text — replace {name} with token from typography.instructions.md

// Sizing - Use tokens from spacing.instructions.md
className="max-w-xl"   // For full-width containers — replace with appropriate container token
className="max-w-md"   // For content containers — replace with appropriate container token

// Border radius - Use design system
className="rounded-default"

// Color application - Use CVA utilities for color schemes
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
className={cn("bg-background text-foreground", bgClass, textClass)}
```

### Example : Forbidden Classes
```typescript
// DON'T USE generic Tailwind text sizes — use project text-* tokens instead
className="text-4xl text-lg text-xl"  // Use text-{name} from typography.instructions.md

// DON'T USE arbitrary values without design system
className="max-w-[800px] rounded-lg"  // Use container/spacing tokens from spacing.instructions.md
```

## VXA Primitive Components

VXA provides pre-styled primitive components (Badge, Button, Card, etc.) that implement the design system. **Never manually style these primitives** — always use the component with the `asChild` pattern when rendering Sitecore fields.

### Badge Component with Sitecore Fields

**Rule:** Use `<Badge asChild>` to render Sitecore Text fields with badge styling. Never manually replicate badge styles.

### Example: Badge with Text Field (CORRECT)
```tsx
import { Badge } from '@/components/vxa/ui/badge';
import { Text } from '@sitecore-content-sdk/nextjs';

<Badge asChild variant="default">
  <Text field={fields.eventType} tag="span" />
</Badge>
```

### Example: Badge Anti-Pattern (FORBIDDEN)
```tsx
// ❌ WRONG - manually styling a badge
<div className="flex min-h-6 items-center rounded-full bg-accent px-3 py-0.5">
  <Text
    field={fields.eventType}
    className="text-{name} font-medium text-accent-foreground"
    tag="span"
  />
</div>

// ✅ CORRECT - use Badge component
<Badge asChild variant="default">
  <Text field={fields.eventType} tag="span" />
</Badge>
```

### Button Component with Sitecore Links

### Example: Button with Link Field (CORRECT)
```tsx
import { Button } from '@/components/vxa/ui/button';
import { Link } from '@sitecore-content-sdk/nextjs';

<Button asChild variant="default" size="default">
  <Link field={fields.ctaLink} />
</Button>
```

### Example: Button Anti-Pattern (FORBIDDEN)
```tsx
// ❌ WRONG - manually styling a button
<Link 
  field={fields.ctaLink} 
  className="rounded-default bg-primary px-4 py-2 text-primary-foreground hover:bg-primary-hover"
/>

// ✅ CORRECT - use Button component
<Button asChild variant="default">
  <Link field={fields.ctaLink} />
</Button>
```

### Choosing Between ButtonBase and Button

| Use case | Component |
|---|---|
| Rendering a **Sitecore `LinkField`** as a styled button or link | `ButtonBase` from `@/components/vxa/button/VXAButton` |
| Programmatic / functional buttons with no Sitecore link source (e.g., "Load more", modal triggers) | `Button` from `@/components/vxa/ui/button` |

**`ButtonBase`** wraps Sitecore's `<Link>` component and handles internal/external link types automatically. Use it whenever the button destination comes from a content author-managed `LinkField`.

```tsx
import { ButtonBase } from '@/components/vxa/button/VXAButton';

// ✅ CORRECT - Sitecore-managed link
<ButtonBase buttonLink={fields.ctaLink} />

// ✅ CORRECT - with additional classes
<ButtonBase buttonLink={fields.ctaLink} className="mt-4" />
```

**`Button`** is for purely functional interactions with no Sitecore link source:

```tsx
import { Button } from '@/components/vxa/ui/button';

// ✅ CORRECT - functional button (no Sitecore link field)
<Button onClick={handleLoadMore} variant="outline">Load more</Button>

// ✅ CORRECT - asChild with a non-Sitecore href
<Button asChild variant="ghost">
  <a href="/internal-page">Go to page</a>
</Button>
```

### Card Component with Sitecore Fields

### Example: Card Usage (CORRECT)
```tsx
import { Card, CardHeader, CardTitle, CardContent } from '@/components/vxa/ui/card';
import { Text, RichText } from '@sitecore-content-sdk/nextjs';

<Card>
  <CardHeader>
    <CardTitle asChild>
      <Text field={fields.title} tag="h3" />
    </CardTitle>
  </CardHeader>
  <CardContent>
    <RichText field={fields.body} />
  </CardContent>
</Card>
```

### Available VXA Primitives

| Component | Purpose | Import Path |
|-----------|---------|-------------|
| **Badge** | Labels, tags, status indicators | `@/components/vxa/ui/badge` |
| **Button** | CTAs, actions, links | `@/components/vxa/ui/button` |
| **Card** | Content containers, panels | `@/components/vxa/ui/card` |
| **Accordion** | Collapsible content sections | `@/components/vxa/ui/accordion` |
| **Alert** | Notifications, warnings | `@/components/vxa/ui/alert` |
| **Dialog** | Modal overlays | `@/components/vxa/ui/dialog` |
| **Tabs** | Tabbed content switchers | `@/components/vxa/ui/tabs` |

**Rule:** Check `src/components/vxa/ui/` for available primitives before manually styling common UI patterns. If a primitive exists, use it with `asChild` for Sitecore field integration.

## Component Identification

Always add a `data-component` attribute to the root element of every variant. This is best practice for debugging — it makes it easy to identify which component is rendering a specific section of the page in browser DevTools.

```tsx
// ✅ CORRECT — always include data-component on the root element
<section
  data-component="ComponentNameDefault"
  className={cn('@container w-full', bgClass, textClass, params?.styles)}
>
  {/* content */}
</section>
```

Use the full variant name (e.g., `ComponentNameDefault`, `ComponentNameVariantName`) so it's clear which variant is rendering.

## Filesystem
When a Jira ticket defines a component, you should adhere to the following file and script structure so that they are compliant as a Velir Experience Accelerator (VXA) component for Next.js. This will ensure consistency, proper integration and facilitate easier maintenance and scalability.

Components are made up of multiple files, in a folder, each serving a specific purpose. The name of the component should be extracted from the Jira ticket title and used to create files and script architecture within those files. The component name itself will be referenced throughout examples in different casing formats as the component name such as component name, component-name or ComponentName. A component may also have multiple display variations known as variants and will be referenced throughout examples as the variant name such as variant name, variant-name or VariantName. A component may also have reusable sections known as sub-components and will be referenced throughout examples as the sub component name such as sub component name, sub-component-name or SubComponentName. When you see any of those you should replace it with the actual component, variant name or sub-component name respectively. If a file doesn't meet the stated requirement condition, then it can be omitted. The parent component folder should be created using the component name in kebab-case format. 

### Name Derivation from Sitecore Rendering Name

The Sitecore rendering name (e.g., `VXA Summary`) and the Next.js file/type names are related but follow different conventions. Use this table:

| Artifact | Derivation | Example (rendering: `VXA Summary`) | Example (rendering: `VXA Pull Quote`) |
|---|---|---|---|
| **Folder name** | Strip `VXA `, kebab-case | `summary/` | `pull-quote/` |
| **File names** | Strip `VXA `, PascalCase | `Summary.tsx`, `Summary.props.ts` | `PullQuote.tsx`, `PullQuote.props.ts` |
| **Type/export names** | Strip `VXA `, PascalCase | `SummaryProps`, `SummaryDefault` | `PullQuoteProps`, `PullQuoteDefault` |
| **Sitecore componentName** | `VXA` → `Vxa`, remove spaces/hyphens | `VxaSummary` | `VxaPullQuote` |
| **Component map import alias** | Same as Sitecore componentName | `import * as VxaSummary from '...'` | `import * as VxaPullQuote from '...'` |
| **Component map key** | Same as Sitecore componentName | `['VxaSummary', VxaSummary]` | `['VxaPullQuote', VxaPullQuote]` |

**Key rule:** File names and TypeScript type names use the **base name** (without `VXA`/`Vxa` prefix). The `Vxa` prefix appears **only** in the Sitecore `componentName` field, the component map import alias, and the component map key. This matches the established pattern: `rich-text/RichText.tsx` (not `VxaRichText.tsx`), `hero/Hero.tsx` (not `VxaHero.tsx`), etc.

Managed items, also known as insertable items or child items, mentioned in a Jira ticket should be placed in a `parts` subfolder within the main component folder. Managed items script structure should be generated following the variant format. They may also have their own props and mock files created alongside them.

Sub-components are smaller, reusable pieces of UI that are part of a larger component that are not defined by managed items. If the requirement condition is met, a sub-components folder named after the function of the sub-component, using kebab-case, should be created within the `parts` subfolder within the main component folder. Sub-component should follow variant file formats.They may also have their own props and mock file created alongside them. 

### File Types and Extensions
Below are the component files, conditions and their naming specifications:

- Props files
  - Purpose: Data type definitions
  - Requirement Condition: always required
  - Naming Convention: PascalCase
  - Extension: `.props.ts`
  - Example: `ComponentName.props.ts`
- Variant files
  - Purpose: Different visual or functional variations of the component
  - Requirement Condition: at least one variant (default) required, additional variants as needed
  - Naming Convention: PascalCase with variant name suffix
  - Extension: `.tsx`
  - Example: `ComponentNameDefault.tsx`, `ComponentNameVariantName.tsx`
- Managed Item files
  - Purpose: Separate parts of a component that can be reused and has it's own data structure
  - Requirement Condition: only if Jira ticket specifies managed items
  - Naming Convention: PascalCase with variant name suffix
  - Extension: `.tsx`
  - Example: `ComponentNameItem.tsx`
- Sub Component files
  - Purpose: Smaller reusable pieces of UI within a component
  - Requirement Condition: only if there are reusable sections of code that aren't managed items
  - Naming Convention: PascalCase with variant name suffix
  - Extension: `.tsx`
  - Example: `SubComponentName.tsx`
- Main Component files
  - Purpose: Exports with Sitecore page context
  - Requirement Condition: always required
  - Naming Convention: PascalCase
  - Extension: `.tsx`
  - Example: `ComponentName.tsx`
- Mock files
  - Purpose: Data type populate with realistic mock data for testing and Storybook
  - Requirement Condition: always required
  - Naming Convention: PascalCase
  - Extension: `.mock.tsx`
  - Example: `ComponentName.mock.tsx`
- Dictionary File
  - Purpose: Component dictionary items for localization
  - Requirement Condition: only if jira ticket specifies dictionary items
  - Naming Convention: PascalCase
  - Extension: `.dictionary.ts`
  - Example: `ComponentName.dictionary.ts`
- Story files
  - Purpose: Storybook stories for component visualization and testing
  - Requirement Condition: always required
  - Naming Convention: PascalCase
  - Extension: `.stories.tsx`
  - Example: `ComponentName.stories.tsx`
- Hooks
  - Purpose: Custom React hooks for component logic
  - Requirement Condition: only if logic requires custom hooks
  - Naming Convention: kebab-case with "use" prefix
  - Extension: `.ts`
  - Example: `use-product-data.ts`
- Utilities
  - Purpose: Helper functions for component logic 
  - Requirement Condition: only if logic is long or dense enough to be split out into utility functions
  - Naming Convention: kebab-case
  - Extension: `.ts`
  - Example: `format-currency.ts`

### File Creation Order
When creating a new component, files should be created in the following order to ensure proper dependencies and structure:
1. Dictionary file (if applicable)
2. Props file
3. Mock file
4. Managed Item files (if applicable)
5. Sub-component files (if applicable)
6. Variant files
   - 4a. Default variant (always required)
   - 4b. Additional variants as needed
7. Hooks (if applicable)
8. Utilities (if applicable)
9. Main Component file
10. Story files

### Example: Component Directory Structure with all files
```
component-name/
├── parts/
│   ├── ComponentNameItem.props.ts
│   ├── ComponentNameItem.tsx
│   └── sub-component-name/
│       ├── SubComponentName.props.ts
│       └── SubComponentName.tsx
├── variants/
│   ├── ComponentNameDefault.tsx
│   └── ComponentNameVariantName.tsx
├── ComponentName.dictionary.ts
├── ComponentName.mock.tsx
├── ComponentName.props.ts
├── ComponentName.stories.tsx
├── ComponentName.tsx
```

### Example: Component Directory Structure with default variant and custom styles
```
component-name/
├── variants/
│   ├── ComponentNameVariantName.tsx
│   └── ComponentNameDefault.tsx
├── ComponentName.dictionary.ts
├── ComponentName.mock.tsx
├── ComponentName.props.ts
├── ComponentName.stories.tsx
├── ComponentName.tsx
```

### Example: Component Directory Structure with a managed item
```
component-name/
├── parts/
│   ├── ComponentNameItem.props.ts
│   └── ComponentNameItem.tsx
├── variants/
│   └── ComponentNameDefault.tsx
├── ComponentName.dictionary.ts
├── ComponentName.mock.tsx
├── ComponentName.props.ts
├── ComponentName.stories.tsx
├── ComponentName.tsx
```

### Example: Component Directory Structure with a sub-component
```
component-name/
├── parts/
│   └── sub-component/
│       ├── SubComponent.props.ts
│       └── SubComponent.tsx
├── variants/
│   └── ComponentNameDefault.tsx
├── ComponentName.dictionary.tsx
├── ComponentName.mock.tsx
├── ComponentName.props.ts
├── ComponentName.stories.tsx
├── ComponentName.tsx
```

### Example: Component Directory Structure with minimal files
```
component-name/
├── variants/
│   └── ComponentNameDefault.tsx
├── ComponentName.mock.tsx
├── ComponentName.props.ts
├── ComponentName.stories.tsx
├── ComponentName.tsx
```

### Example: Use Product Data Hook
```
├── hooks/
    └── use-product-data.ts
```

### Example: Format Currency Utility
```
├── utils/
    └── format-currency.ts
```
