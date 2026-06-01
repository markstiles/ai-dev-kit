
# Next.js Variant File Generation

## Heading Statements
Specific types of components will require a heading statement indicating it that it will have javascript that should run in the client environment. This occurs when the component uses React hooks (useState, useEffect, useId, etc.), Event handlers (onClick, onSubmit, etc.), Browser-only APIs, Interactive components, or Third-party libraries that require client-side JS. If any of these cases are indicated, the file must include the 'use client' directive at the top of the file.

## Import Statements
Variants are where the core functionality is and as a result use the widest variety of imports statements including for enumerations, parameters, fallbacks, fields and functions. All imports should be included at the top of the file. Here are some examples of common import statements used within variants and when to use them.

### Example : Required Import
```typescript
import React from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ComponentNameProps } from '../ComponentName.props';
```

### Example : Required Import for Managed Items
```typescript
import React from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ComponentNameItemProps } from '../ComponentNameItem.props';
```

### Example : Required Import for Sub Components
```typescript
import React from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { SubComponentNameProps } from '../SubComponentName.props';
```

### Example : Required Import with additional React functions
The additional functions from React should be included when they are used within the variant. Any not needed imports should be omitted.
```typescript
import React, { useId, useRef, useEffect, useState, JSX } from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ComponentNameProps } from '../ComponentName.props';
```

### Example : Optional Import for cn utility
The cn function is a utility for conditionally merging CSS class names. If a component needs to merge groups of CSS classes or CSS classes with conditions then this will be needed.

```typescript
import { cn } from '@/lib/utils';
```

### Example : Optional Import for fields from Sitecore Content SDK
If the component uses fields from Sitecore Content SDK such as Text or RichText, these imports should be included as needed. Any not needed imports should be omitted.
```typescript
import { Text } from '@sitecore-content-sdk/nextjs';
import { RichText } from '@sitecore-content-sdk/nextjs';
import { withDatasourceCheck } from '@sitecore-content-sdk/nextjs';
import { Link as JssLink, LinkField, TextField } from '@sitecore-content-sdk/nextjs';
import { Field, ImageField } from '@sitecore-content-sdk/nextjs';
```

### Example : Optional Import for fields from Sitecore Content SDK
If the component uses Head from Next.js for SEO or other head management, this import should be included.
```typescript
import Head from 'next/head';
```

### Example : Optional Import for other libraries and components
Depending on the functionality of the component, various other libraries and components may be needed. Here are some examples:
```typescript
import client from 'lib/sitecore-client';
import { ComponentProps } from 'lib/component-props';
```

### Example : Optional Import for VXA components and utilities
If the component uses VXA components or utilities, these imports should be included as needed. Any not needed imports should be omitted.
```typescript
import { AnimatedSection } from '@/components/vxa/ui/animated-section/AnimatedSection';
import { ImageWrapper } from '@/components/vxa/image/ImageWrapper';
import { MediaEditor } from '@/components/vxa/ui/editing/MediaEditor';
import { VideoPlayer } from '@/components/vxa/video/parts/VideoPlayer';
import { ButtonBase } from '@/components/vxa/button/VXAButton';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
```

### Example : Optional Import for component specific sub components and utilities
If the component uses specific sub components or utilities, these imports should be included as needed. Any not needed imports should be omitted.
```typescript
import { EntityName } from '../EntityNme';
import { functionNameData } from '../FunctionFile.utils';
```

### Example : Optional Import for 3rd party libraries
If the component uses 3rd party libraries for animations, state management, or other functionalities, these imports should be included as needed. Any not needed imports should be omitted.
```typescript
import { motion, useScroll, useTransform } from 'framer-motion';
```

### Example : Optional Import for enumerations
If the component uses enumerations for parameters or configurations, these imports should be included as needed. Any not needed imports should be omitted.
```typescript
import { EnumValues } from '@/enumerations/generic.enum';
import { ComponentProps } from '@/lib/component-props';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';
import { TextOrientation } from '@/enumerations/TextOrientation.enum';
import { Orientation } from '@/enumerations/Orientation.enum';
```

### Example : Optional Import for useTranslate (Localization)
Include localization for component translations. Each variant handles its own translation keys independently using the `useTranslate` hook.
```typescript
import { useTranslate } from '@/hooks/use-translate';
```

#### Usage
Call `useTranslate` at the top of your variant component for each translation key. Pass the translation key and a fallback text to display if the translation is not found.

```typescript
const myLabel = useTranslate('componentName_myLabelKey', 'Default Label Text');
const myPlaceholder = useTranslate('componentName_placeholderKey', 'Enter text...');
```

#### Best Practices
- Use consistent key naming: `componentName_fieldOrFeatureName` (e.g., `video_openInModalLabel`, `eventHeader_eventTypeAriaLabel`)
- Define translation keys at the top of the variant component before JSX
- Use meaningful fallback text that describes the field or purpose
- Always use `useTranslate` for all text strings that need to be localized, as this makes dictionary keys and their default values discoverable throughout the codebase
- Each variant is responsible for its own translations; do not pass translations as props from the main component

## Rich Text and Prose Styling

When a component renders a `RichText` field, it needs prose/typography styling to format the authored HTML (headings, paragraphs, lists, links). There are two approaches:

### Option 1: Use the `Prose` wrapper component
For components that need **standard** rich text formatting matching the project's global typographic rules, wrap the `<RichText>` output in the shared `Prose` component:

```typescript
import { Prose } from '../../prose/Prose';
import { RichText } from '@sitecore-content-sdk/nextjs';

<Prose data-component="ComponentName" className="w-full">
  <RichText field={fields.text} />
</Prose>
```

`Prose` applies consistent heading, paragraph, list, and link styles from the design system. Use this for general-purpose rich text components like Body Text or Rich Text.

### Option 2: Inline prose modifiers for component-specific styling
When the component needs **custom** rich text formatting that differs from the global `Prose` styles (e.g., different list numbering, unique spacing, or component-specific typography), apply Tailwind `prose-*` modifier classes or arbitrary CSS selectors directly:

```typescript
<div className={cn(
  'prose max-w-none',
  'prose-p:text-{name} prose-p:text-current',   // replace {name} with token from typography.instructions.md
  'prose-ol:list-decimal prose-ol:pl-6',
  'prose-li:text-{name} prose-li:text-current prose-li:mb-3',
  '[&_ol_ol]:list-[lower-alpha] [&_ol_ol]:pl-4',
)}>
  <RichText field={fields.text} />
</div>
```

### Tailwind prose and list styling reference

The `@tailwindcss/typography` plugin (loaded in `globals.css`) provides `prose-*` modifier classes for styling child elements:

| Modifier | Target | Example |
|---|---|---|
| `prose-p:` | `<p>` tags | `prose-p:text-{name}` |
| `prose-h1:` through `prose-h6:` | Headings | `prose-h2:text-{name}` |
| `prose-ol:` | `<ol>` tags | `prose-ol:list-decimal` |
| `prose-ul:` | `<ul>` tags | `prose-ul:list-disc` |
| `prose-li:` | `<li>` tags | `prose-li:text-{name}` |
| `prose-a:` | `<a>` tags | `prose-a:underline` |
| `prose-strong:` | `<strong>` tags | `prose-strong:text-inherit` |

> Replace `{name}` with the appropriate typography token from the project's `typography.instructions.md`. Token names vary per project.

For **nested elements** or cases `prose-*` modifiers don't cover (e.g., nested list levels, CSS counters), use Tailwind's arbitrary CSS selector syntax:

```typescript
// Nested ordered lists with different marker styles
'[&_ol]:list-decimal [&_ol_ol]:list-[lower-alpha] [&_ol_ol_ol]:list-[lower-roman]'

// Custom spacing on nested items
'[&_ol>li]:mb-3 [&_ol_ol>li]:mb-1'

// CSS counters for custom numbering (when standard list-style-type is insufficient)
'[&_ol]:counter-reset-[item] [&_ol>li]:counter-increment-[item]'
```

**Key rule:** Tailwind supports CSS `list-style-type` values via `list-[value]` (e.g., `list-[lower-alpha]`, `list-[lower-roman]`, `list-[upper-alpha]`). For custom counter formatting beyond what `list-style-type` offers, use a small custom CSS class in a `.css` file rather than trying to force it into Tailwind utility classes.

## Color Scheme Implementation
The color scheme should be applied using the CVA (Class Variance Authority) utility function `getColorClassNamesCva()` which returns appropriate Tailwind classes based on the color scheme. Always use existing `ColorScheme` enum from '@/enumerations/ColorScheme.enum'. You should never create a custom theme enumeration. There will be one supplied by the core architecture.

### Example : color scheme property definition within a variant
```typescript
// Extract color scheme from rendering params.
const colorScheme = props?.params?.colorScheme;
```

### Example : applying color scheme within a variant 
```typescript
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
...
<section data-component="ComponentName"  className={cn('@container', bgClass, textClass)}>
```

## Field Validation Patterns
The fields object should be validated at the start of the component. If `fields` is `undefined` — meaning the component has no datasource item assigned in Sitecore — return `NoDataFallback`.

`NoDataFallback` renders nothing in live mode and shows an author-friendly hint in page editing mode: *"<ComponentName> requires a datasource item assigned. Please assign a datasource item to edit the content."* This ensures content authors can see and fix unassigned datasources without breaking the live page.

```typescript
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';

// At the top of the variant, before any field access:
if (!fields) {
  return <NoDataFallback componentName="ComponentNameDefault" isPageEditing={isPageEditing} />;
}
```

Pass the full variant name as `componentName` so the editing hint is specific (e.g., `"HeroDefault"`, `"PromoVariantName"`).

Individual optional fields within `fields` use conditional rendering — `NoDataFallback` is only for the case where the entire `fields` object is missing.

### Layout Service Data Structure Validation
Field values are accessed via `.value` property. For example: `fields.title.value`.

#### Example : Individual Field Validation for Layout Service
```typescript
{fields.image?.value?.src && (
  <img src={fields.image.value.src} alt={fields.image.value.alt || ''} />
)}
```

> **GraphQL validation patterns** have been moved to [nextjs-file-variant-graphql.instructions.md](nextjs-file-variant-graphql.instructions.md). Load that file only when the component uses a GraphQL data model.

## Page Editing Mode
When the page is in editing mode, indicated by the `isPageEditing` prop being true, all fields should be iterated through and rendered whether they have values or not. This allows content authors to see and edit all fields in the Sitecore Experience Editor or Pages editor.

### Critical Rule: Single Render Path for Pages Compatibility
**NEVER use early returns that bypass editable fields in editing mode.** Sitecore Pages relies on the rendered markup to attach editing handles and field chrome. When you short-circuit with an early return (e.g., returning a "no content" fallback), Pages sees only that fallback markup and loses the editing context for the real fields.

**Correct pattern:**
```typescript
// ✅ CORRECT - Single render path, empty state shown INSIDE the component
return (
  <section data-component="MyComponent">
    {(title?.value || isPageEditing) && (
      <Text tag="h2" field={title} editable={isPageEditing} />
    )}
    {!items || items.length === 0 ? (
      <p>No items available. Component will be hidden on the live site.</p>
    ) : (
      <div>{/* Render items */}</div>
    )}
  </section>
);
```

> **Advanced page editing cases** (managed items with React controls, links wrapping fields, dynamic/external data) have been moved to [nextjs-file-variant-advanced.instructions.md](nextjs-file-variant-advanced.instructions.md). Load that file only when the component has managed items, link-wrapped fields, or dynamic data.

### Example : Page Editing Handler
```typescript
{(!!fields.description?.value || isPageEditing) && (
  <Text field={fields.description} className="mb-6" />
)}
```

## Variant Composition

### Example : Default Variant
```typescript
import { Text, RichText } from '@sitecore-content-sdk/nextjs';
import React from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';
import { ComponentNameProps } from '../ComponentName.props';
import { cn } from '@/lib/utils';

export const ComponentNameDefault: React.FC<ComponentNameProps> = (props) => {
  const { params, fields, isPageEditing = false } = props;

  // if component data structure includes colorScheme
  const colorScheme = params?.colorScheme;
  const { bgClass, textClass } = getColorClassNamesCva(colorScheme);

  if (!fields) {
    return <NoDataFallback componentName="ComponentNameDefault" isPageEditing={isPageEditing} />;
  }

  return (
    <section
      data-component="ComponentNameDefault"
      className={cn(
        '@container max-w-xl rounded-default mx-auto p-6 w-full bg-background text-foreground',
        bgClass, textClass, params?.styles
      )}
    >
      {/* Component fields and structure */}
    </section>
  );
};
```

### Example : Additional Variants
```typescript
import { Text, RichText } from '@sitecore-content-sdk/nextjs';
import React from 'react';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';
import { ComponentNameProps } from '../ComponentName.props';
import { cn } from '@/lib/utils';

export const ComponentNameVariantName: React.FC<ComponentNameProps> = (props) => {
  const { params, fields, isPageEditing = false } = props;
  
  // if component data structure includes colorScheme
  const colorScheme = params?.colorScheme;
  const { bgClass, textClass } = getColorClassNamesCva(colorScheme);

  if (!fields) {
    return <NoDataFallback componentName="ComponentNameVariantName" isPageEditing={isPageEditing} />;
  }

  return (
    <section
      data-component="ComponentNameVariantName"
       className={cn(
        '@container w-full text-foreground',
        bgClass, textClass, params?.styles
      )}
    >
      {/* Component fields and structure */}
    </section>
  );
};
```

> **Managed items variants, link wrapper variants, and GraphQL variant examples** have been moved to:
> - [nextjs-file-variant-advanced.instructions.md](nextjs-file-variant-advanced.instructions.md) — managed items, link wrappers
> - [nextjs-file-variant-graphql.instructions.md](nextjs-file-variant-graphql.instructions.md) — GraphQL variant composition

## Fields and Structure — Layout Service

### Example : Layout Service 
```typescript
const MyComponent: React.FC<MyComponentProps> = (props) => {
  const { fields, params, isPageEditing = false } = props;
  
  // Early validation of required fields
  if (!fields) {
    return <NoDataFallback componentName="MyComponent" isPageEditing={isPageEditing} />;
  }
  
  // Destructure fields for cleaner access in JSX
  const { title, description, image, link } = fields;
  
  // Use Content SDK components that handle field objects directly
  return (
    <section className={cn("@container w-full", params?.styles)} data-component="MyComponent">
      {/* Required fields don't need conditional checks */}
      <Text field={title} className="text-2xl font-bold mb-4" />
      
      {/* Conditional rendering for optional fields */}
      {(!!description?.value || isPageEditing) && (
        <Text field={description} className="mb-6" />
      )}
      
      {(!!image?.value?.src || isPageEditing) && (
        <ImageWrapper 
          field={image}
          className="w-full h-auto object-cover rounded-lg shadow-md"
        />
      )}
      
      {!!link?.value?.href && (
        <ButtonBase buttonLink={link} />
      )}
    </section>
  );
};
```
