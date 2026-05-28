# VXA Component Patterns Reference

Complete pattern reference for building VXA components. Use this when you need a full working example rather than a summary.

## Table of Contents
1. [File Structure](#file-structure)
2. [Props Pattern](#props-pattern)
3. [Main Component Pattern](#main-component-pattern)
4. [Variant Pattern](#variant-pattern)
5. [Mock Data Pattern](#mock-data-pattern)
6. [Storybook Story Pattern](#storybook-story-pattern)
7. [Managed Items Pattern (parts/)](#managed-items-pattern)
8. [GraphQL vs Layout Service](#graphql-vs-layout-service)
9. [Color Scheme Pattern](#color-scheme-pattern)
10. [Container Query Pattern](#container-query-pattern)

---

## File Structure

```
headapps/nextjs-content-sdk/src/components/vxa/{component-name}/
├── parts/                              # Optional — managed items and sub-components
│   ├── ComponentNameItem.props.ts
│   └── ComponentNameItem.tsx
├── variants/
│   ├── ComponentNameDefault.tsx        # Default/primary variant
│   └── ComponentNameAlternate.tsx      # Additional variants if needed
├── ComponentName.dictionary.ts         # Optional — localization keys
├── ComponentName.mock.tsx              # Mock data for Storybook and tests
├── ComponentName.props.ts              # TypeScript interfaces (3-part structure)
├── ComponentName.stories.tsx           # Storybook documentation
└── ComponentName.tsx                   # Main export — thin Sitecore context wrapper
```

---

## Props Pattern

Three-part structure: Params (rendering params) → Fields (CMS data) → Combined Props.

```ts
// ComponentName.props.ts
import { ComponentRendering, Field, ImageField, LinkField, RichTextField } from '@sitecore-content-sdk/nextjs';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';
import { EnumValues } from '@/enumerations/generic.enum';
import { ComponentProps } from '@/lib/component-props';

/**
 * Rendering parameters — set by authors in the CMS rendering properties panel.
 * These control visual behavior, not content.
 */
export type ComponentNameParams = {
  params?: {
    colorScheme?: EnumValues<typeof ColorScheme>;
    styles?: string;
    [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
};

/**
 * Fields — content from Sitecore Layout Service or datasource.
 * These are what authors edit inline in Experience Editor.
 */
export type ComponentNameFields = {
  fields?: {
    title?: Field<string>;
    description?: RichTextField;
    image?: ImageField;
    link?: LinkField;
  };
};

/**
 * Combined props type used by main component and all variants.
 */
export type ComponentNameProps = ComponentProps &
  ComponentNameFields &
  ComponentNameParams & {
    rendering: ComponentRendering & {
      params: {
        colorScheme?: EnumValues<typeof ColorScheme>;
      };
    };
    isPageEditing?: boolean;
  };
```

---

## Main Component Pattern

Thin wrapper. Only job: read `isPageEditing` from Sitecore context and route to variants.

```tsx
// ComponentName.tsx
import { useSitecore } from '@sitecore-content-sdk/nextjs';
import React from 'react';
import { ComponentNameProps } from './ComponentName.props';
import { ComponentNameDefault } from './variants/ComponentNameDefault';
// import { ComponentNameAlternate } from './variants/ComponentNameAlternate';

/**
 * ComponentName — [one-line description]
 *
 * Wraps variants with Sitecore page context.
 * Add additional named exports here for each variant that Sitecore can select.
 */
export const Default: React.FC<ComponentNameProps> = (props) => {
  const { page } = useSitecore();
  const isPageEditing = page?.mode?.isEditing ?? false;
  return <ComponentNameDefault {...props} isPageEditing={isPageEditing} />;
};

// Uncomment if additional variants are needed:
// export const Alternate: React.FC<ComponentNameProps> = (props) => {
//   const { page } = useSitecore();
//   const isPageEditing = page?.mode?.isEditing ?? false;
//   return <ComponentNameAlternate {...props} isPageEditing={isPageEditing} />;
// };
```

---

## Variant Pattern

All visual code lives here. Use the full VXA ruleset.

```tsx
// variants/ComponentNameDefault.tsx
import { Text, RichText, Image as SitecoreImage } from '@sitecore-content-sdk/nextjs';
import React from 'react';
import { ButtonBase } from '@/components/vxa/button/VXAButton';
import { ImageWrapper } from '@/components/vxa/image/ImageWrapper';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { cn } from '@/lib/utils';
import { getColorClassNamesCva } from '@/lib/utils/colorSchemeCva';
import { ComponentNameProps } from '../ComponentName.props';

/**
 * ComponentNameDefault — [description of this variant's purpose and layout]
 */
export const ComponentNameDefault: React.FC<ComponentNameProps> = (props) => {
  const { fields, rendering, isPageEditing = false } = props;
  const { colorScheme } = rendering?.params || {};
  const { bgClass, textClass } = getColorClassNamesCva(colorScheme);

  // Always validate fields first
  if (!fields) {
    return <NoDataFallback componentName="ComponentName" isPageEditing={isPageEditing} />;
  }

  const { title, description, image, link } = fields;

  return (
    <section
      data-component="ComponentNameDefault"
      className={cn(
        '@container relative w-full',
        bgClass,
        textClass
      )}
    >
      <div className="max-w-480 mx-auto px-6 py-12 md:py-16">

        {/* Required field — render directly */}
        <Text
          tag="h2"
          field={title}
          className="text-heading-b-fluid font-semibold mb-4"
        />

        {/* Optional field — gate with value check or editing mode */}
        {(!!description?.value || isPageEditing) && (
          <RichText
            field={description}
            className="text-body-base-fluid mb-6 max-w-150"
          />
        )}

        {/* Image with editing support */}
        {(!!image?.value?.src || isPageEditing) && (
          <div className="relative w-full aspect-16/9 mb-8 rounded-default overflow-hidden">
            <ImageWrapper
              field={image}
              className="absolute inset-0 object-cover w-full h-full"
              isPageEditing={isPageEditing}
            />
          </div>
        )}

        {/* Link as CTA button */}
        {(!!link?.value?.href || isPageEditing) && (
          <ButtonBase
            buttonLink={link}
            isPageEditing={isPageEditing}
            variant="default"
          />
        )}
      </div>
    </section>
  );
};
```

---

## Mock Data Pattern

Realistic data. Used by Storybook and tests. Match the exact Props shape.

```tsx
// ComponentName.mock.tsx
import { ComponentNameProps } from './ComponentName.props';

export const ComponentNameMock: ComponentNameProps = {
  rendering: {
    componentName: 'ComponentName',
    dataSource: '/sitecore/content/Site/ComponentName/ComponentName-1',
    params: {
      colorScheme: 'default',
    },
  },
  params: {
    colorScheme: 'default',
  },
  fields: {
    title: { value: 'Real headline from the source design' },
    description: {
      value: '<p>Realistic supporting copy that gives context to the section above.</p>',
    },
    image: {
      value: {
        src: 'https://placehold.co/1280x720',
        alt: 'Descriptive alt text for the image',
        width: 1280,
        height: 720,
      },
    },
    link: {
      value: {
        href: '#',
        text: 'Call to Action',
        linktype: 'internal',
        target: '',
        title: '',
        querystring: '',
        id: '{00000000-0000-0000-0000-000000000000}',
        anchor: '',
      },
    },
  },
  isPageEditing: false,
};

// Variant mocks for color schemes
export const ComponentNamePrimaryMock: ComponentNameProps = {
  ...ComponentNameMock,
  rendering: {
    ...ComponentNameMock.rendering,
    params: { colorScheme: 'primary' },
  },
  params: { colorScheme: 'primary' },
};
```

---

## Storybook Story Pattern

Document all variants. Include color scheme variations for themed components.

```tsx
// ComponentName.stories.tsx
import type { Meta, StoryObj } from '@storybook/react';
import { Default as ComponentName } from './ComponentName';
import { ComponentNameMock, ComponentNamePrimaryMock } from './ComponentName.mock';

const meta: Meta<typeof ComponentName> = {
  title: 'VXA/ComponentName',
  component: ComponentName,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof ComponentName>;

export const DefaultStory: Story = {
  name: 'Default',
  args: ComponentNameMock,
};

export const PrimaryStory: Story = {
  name: 'Primary Color Scheme',
  args: ComponentNamePrimaryMock,
};

export const EditingModeStory: Story = {
  name: 'Editing Mode (No Data)',
  args: {
    ...ComponentNameMock,
    fields: undefined,
    isPageEditing: true,
  },
};
```

---

## Managed Items Pattern

Use when a component has a repeatable child item (e.g. accordion items, card grid items, list entries). Children come from Sitecore via GraphQL.

```ts
// parts/ComponentNameItem.props.ts
import { Field, ImageField, LinkField } from '@sitecore-content-sdk/nextjs';

export type ComponentNameItemFields = {
  title?: Field<string>;
  description?: Field<string>;
  image?: ImageField;
  link?: LinkField;
};

export type ComponentNameItemProps = {
  fields: ComponentNameItemFields;
  isPageEditing?: boolean;
};
```

```tsx
// parts/ComponentNameItem.tsx
import { Text } from '@sitecore-content-sdk/nextjs';
import React from 'react';
import { cn } from '@/lib/utils';
import { ComponentNameItemProps } from './ComponentNameItem.props';

export const ComponentNameItem: React.FC<ComponentNameItemProps> = ({
  fields,
  isPageEditing = false,
}) => {
  return (
    <article className="@container flex flex-col gap-4 p-6 rounded-default bg-card">
      {(!!fields.title?.value || isPageEditing) && (
        <Text tag="h3" field={fields.title} className="text-heading-c-fluid font-semibold" />
      )}
      {(!!fields.description?.value || isPageEditing) && (
        <Text tag="p" field={fields.description} className="text-body-base-fluid text-muted-foreground" />
      )}
    </article>
  );
};
```

For the parent props with GraphQL, extend the fields type:

```ts
export type ComponentNameFields = {
  fields?: {
    data: {
      datasource: {
        title?: { jsonValue: Field<string> };
        items?: {
          results: Array<{
            title?: { jsonValue: Field<string> };
            description?: { jsonValue: Field<string> };
          }>;
        };
      };
    };
  };
};
```

---

## GraphQL vs Layout Service

### Layout Service (simpler — for most components)

Fields are accessed directly. Use when the component has a datasource with a flat set of fields.

```tsx
// In variant:
const { title, description } = fields; // direct access
<Text field={title} />
```

### GraphQL (for components with managed child items)

Fields are nested. Use when the component queries for child items or cross-referenced content.

```tsx
// In variant:
const datasource = fields?.data?.datasource;
const titleField = datasource?.title?.jsonValue;
const items = datasource?.items?.results ?? [];

<Text field={titleField} tag="h2" className="text-heading-b-fluid" />
{items.map((item, i) => (
  <ComponentNameItem key={i} fields={{
    title: item.title?.jsonValue,
    description: item.description?.jsonValue,
  }} isPageEditing={isPageEditing} />
))}
```

Read `instructions/component-files/nextjs-guidelines.instructions.md` for the full decision guide on when to use each.

---

## Color Scheme Pattern

For components that support multiple color themes (default, primary, secondary, accent).

```tsx
import { getColorClassNamesCva } from '@/lib/utils/colorSchemeCva';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';

// In variant:
const { colorScheme = ColorScheme.DEFAULT } = rendering?.params || {};
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);

// Apply to root:
<section className={cn('@container w-full', bgClass, textClass)}>

// Conditional child styling based on scheme:
<ButtonBase
  buttonLink={fields.link}
  isPageEditing={isPageEditing}
  variant={colorScheme === 'primary' ? 'secondary' : 'default'}
/>
```

Mock data should include at least a `default` and `primary` variant for stories.

---

## Container Query Pattern

Prefer container queries over viewport media queries for component-level responsiveness. Components respond to their container width, not the viewport — more composable inside Sitecore placeholders.

```tsx
// Base container on root element
<section className="@container w-full">

  {/* Container-query responsive grid */}
  <div className="grid grid-cols-1 @md:grid-cols-2 @lg:grid-cols-3 gap-6">
    {items.map(...)}
  </div>

  {/* Container-query responsive text */}
  <p className="text-body-base-fluid @md:text-body-lg-fluid">

  {/* Detect container width in JS */}
  const containerRef = useRef<HTMLElement>(null);
  const isMobile = useContainerQuery(containerRef, 'md', 'max');
  // use isMobile to swap images or change layout imperatively
</section>
```

Use viewport breakpoints (`md:`, `xl:`) only for truly viewport-dependent behavior (e.g., sticky nav threshold, viewport-filling hero).

---

## component-map.ts Registration

After creating a component, add it to the registry. Find the VXA Components section and add in alphabetical order:

```ts
// Import (alphabetical in the VXA Components block):
import * as VxaComponentName from '@/components/vxa/component-name/ComponentName';

// Map entry (alphabetical):
['VxaComponentName', VxaComponentName],
```

The map key must match the Sitecore rendering definition name exactly.
