# Development Getting Started Guide

This guide helps developers get up to speed on the VXA (Velir Experience Accelerator) codebase. VXA is a starter for Sitecore XM Cloud implementations using Next.js, React, TypeScript, and Tailwind CSS. Development is driven by the `@Development` agent, which follows a Jira-first workflow — every build begins with Jira tickets that produce requirements, Sitecore items, and Next.js component code.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Initial Setup](#initial-setup)
3. [New Project Setup Workflow](#new-project-setup-workflow)
4. [Understanding the Codebase](#understanding-the-codebase)
5. [Component Architecture](#component-architecture)
6. [Design System & Theming](#design-system--theming)
7. [Development Workflow](#development-workflow)
8. [Best Practices](#best-practices)
9. [Troubleshooting](#troubleshooting)

---

## Prerequisites

Before you begin, ensure you have:

- **Node.js** 24.x (VXA uses current LTS version as a standard)
- **npm** 8.x or later
- **Git**
- **VS Code** with GitHub Copilot extension (required — the `@Development` agent runs here)
- **Jira** access and API token ([create here](https://id.atlassian.com/manage-profile/security/api-tokens)) — **required**, all work begins from Jira tickets
- **Sitecore XM Cloud** instance access
- **Figma** access with TokenSync plugin installed (required when tickets include Figma URLs)
- **Figma Personal Access Token** ([create here](https://www.figma.com/developers/api#access-tokens))

---

## Initial Setup

### 1. Clone the Repository

```bash
git clone https://github.com/velir/velir-xm-cloud-accelerator.git
cd velir-xm-cloud-accelerator
```

### 2. Install Dependencies

From the project root:

```bash
npm install
```

This installs all dependencies for the monorepo (frontend, CLI tools, etc.).

### 3. Set Up MCP Servers

Model Context Protocol (MCP) servers connect GitHub Copilot to external services like Figma and Jira, enabling AI-assisted component generation.

#### Figma MCP Setup

1. Create/copy your Figma Personal Access Token ([guide](https://www.figma.com/developers/api#access-tokens))
2. Open VS Code Command Palette: `Cmd/Ctrl + Shift + P`
3. Select `MCP: List Servers`
4. Select `Framelink Figma MCP`
5. Enter your Figma access token when prompted

#### Jira MCP Setup

1. Create/copy your Jira API Token ([guide](https://id.atlassian.com/manage-profile/security/api-tokens))
2. Open VS Code Command Palette: `Cmd/Ctrl + Shift + P`
3. Select `MCP: List Servers`
4. Select `mcp-atlassian`
5. Enter your Jira credentials when prompted

---

## New Project Setup Workflow

When starting a new project with this codebase, follow these steps to adapt the starter for your project's brand and design system:

### Step 1: Export Design Tokens from Figma

1. **Open your project's Figma file** containing the design system/tokens
2. **Switch to Dev Mode** in Figma (toggle in top-right)
3. **Run the TokenSync plugin:**
   - Find TokenSync in the Dev Mode plugins menu (right sidebar)
   - Click "Generate Token JSON"
   - Copy the generated JSON output
4. **Save the token JSON** to the project:
   - Path: `headapps/nextjs-content-sdk/tokens.json`
   - Replace the entire contents with your exported JSON

### Step 2: Sync Design Tokens with Tailwind

Run the VXA TokenSync command to convert the Figma tokens into Tailwind CSS theme files:

```bash
npm run vxa -- TokenSync
```

**What this does:**
- Reads `tokens.json`
- Generates theme CSS files in `headapps/nextjs-content-sdk/src/styles/themes/`
- Creates CSS variables with the `--vxa-*` prefix
- Maps design tokens to Tailwind utility classes
- Supports multi-brand and light/dark mode themes

**Known Issue:** There's a bug where theme generation may need to run twice. After running, open `headapps/nextjs-content-sdk/src/styles/themes/inline.css` and verify it contains valid CSS.

**Important Figma URL Requirements:**
- When referencing Figma designs for components, you'll need URLs that include:
  - **File Key** (the alphanumeric ID in the URL)
  - **File Name** (the human-readable name)
  - **Node ID** (the specific frame/component ID, e.g., `?node-id=123:456`)
- Example format: `https://figma.com/design/ABC123XYZ/ProjectName?node-id=1-2`
- This format is required for Figma MCP tools to extract component-specific variables and styles

### Step 3: Update Copilot Instructions

To improve AI-assisted code generation, update the Figma design system reference:

1. Open `.github/instructions/tools/figma.instructions.md`
2. Update the design token tables with your project's actual values:
   - Colors (primary, secondary, accent, etc.)
   - Typography (font sizes, weights, line heights)
   - Spacing scale
   - Border radius values
3. Update any project-specific theme names or color schemes
4. Document any custom design patterns or component conventions

**Why this matters:** GitHub Copilot uses these instructions to generate components that match your design system automatically.

### Step 4: Update Project Metadata

Update basic project information:

1. **Package.json:** Update `name`, `description`, and `version` in:
   - Root `package.json`
   - `headapps/nextjs-content-sdk/package.json`
2. **README.md:** Update project name and description in the root README
3. **Sitecore Config:** Update `headapps/nextjs-content-sdk/.env.local` with your XM Cloud environment values, from SitecoreAI Deploy Developer Settings tab or a team member with access.

### Step 5: Verify Theme Generation

Check that themes were generated correctly:

```bash
# View generated theme files
ls -la headapps/nextjs-content-sdk/src/styles/themes/

# Should see files like:
# - brand-a.css (or your Figma mode name)
# - brand-a-dark.css
# - brand-b.css (if multiple brands exist)
# - inline.css (maps VXA vars to Tailwind)
```

Open these files and verify:
- CSS variables are defined with `--vxa-*` prefix
- OKLCH color values are present
- Theme class selectors match Figma mode names (e.g., `.brand-a`)

### Step 6: Test the Development Server

Start the dev server to verify everything works:

```bash
npm run dev
```

Visit `http://localhost:3000` and verify:
- Page loads without errors
- Styles are applied correctly
- Components render with your new theme

### Step 7: Update Storybook

Launch Storybook to verify components render with the new design system:

```bash
npm run storybook
```

Visit `http://localhost:6006` and verify:
- Existing components display correctly with new theme
- Color schemes are available in controls
- Typography scales are working

---

## Understanding the Codebase

### Project Structure

```
velir-xmcloud-accelerator/
├── .github/
│   ├── instructions/               # Instruction files for AI-assisted dev
│   │   ├── component-files/        # nextjs-file-*.instructions.md
│   │   ├── content-system/         # xmc-*.instructions.md
│   │   ├── design/                 # tailwind, accessibility
│   │   ├── global/                 # solution-context, vxa-core-rules, vxa-patterns
│   │   ├── project-management/     # analysis-schema, manifest-schema
│   │   └── tools/                  # figma, jira
│   ├── agents/                     # Custom Copilot agents
│   └── skills/                     # Skill definitions for agents
├── headapps/
│   └── nextjs-content-sdk/         # Main Next.js frontend application
│       ├── src/
│       │   ├── components/         # React components
│       │   │   ├── vxa/            # VXA component library
│       │   │   │   ├── button/
│       │   │   │   ├── card/
│       │   │   │   └── ...
│       │   ├── styles/             # Tailwind CSS configuration
│       │   │   ├── globals.css     # Main stylesheet entry point
│       │   │   └── themes/         # Theme CSS files (generated)
│       │   │       ├── brand-a.css
│       │   │       ├── brand-a-dark.css
│       │   │       └── inline.css  # Maps VXA vars to Tailwind
│       │   ├── lib/                # Utilities and helpers
│       │   │   ├── component-props.ts
│       │   │   ├── component-map.ts # Component registration
│       │   │   └── utils.ts
│       │   ├── enumerations/       # TypeScript enums (ColorScheme, etc.)
│       │   ├── hooks/              # Custom React hooks
│       │   └── types/              # TypeScript type definitions
│       ├── tokens.json             # Figma design tokens (exported)
│       └── package.json
├── packages/
│   └── cli/                        # VXA CLI tools
│       ├── src/
│       │   ├── generators/         # Code generators (components, etc.)
│       │   └── utils/
│       └── README.md
├── authoring/                      # Sitecore backend configuration
│   ├── items/                      # Sitecore serialized items
│   └── platform/
└── spe/                            # Sitecore PowerShell scripts
    └── features/
```

### Key Directories Explained

#### `/headapps/nextjs-content-sdk/src/components/vxa/`
Contains all reusable VXA components. Each component follows a strict file structure:

```
component-name/
├── variants/
│   ├── ComponentNameDefault.tsx      # Default variant (required)
│   └── ComponentNameVariantName.tsx  # Additional variants (optional)
├── parts/                            # Optional: managed items or sub-components
│   ├── ComponentNameItem.tsx
│   └── sub-component/
│       └── SubComponent.tsx
├── ComponentName.props.ts            # TypeScript prop definitions
├── ComponentName.mock.tsx            # Mock data for Storybook
├── ComponentName.stories.tsx         # Storybook stories
├── ComponentName.tsx                 # Main export with Sitecore context
└── ComponentName.dictionary.ts       # Localization keys (optional)
```

#### `/headapps/nextjs-content-sdk/src/styles/`
Contains the Tailwind CSS configuration:

- **`globals.css`**: Main entry point, imports all theme files and Tailwind core
- **`themes/`**: Auto-generated theme files from Figma tokens
  - Theme files (e.g., `brand-a.css`) define CSS variables with `--vxa-*` prefix
  - `inline.css` maps VXA variables to Tailwind's internal token system

#### `/headapps/nextjs-content-sdk/src/lib/`
Utilities and core functionality:

- **`component-map.ts`**: Registers components for Sitecore. **Must be updated manually when adding new components.**
- **`utils.ts`**: Contains `cn()` function for conditional class merging
- **`component-props.ts`**: Base component prop types

#### `/.github/instructions/`
Instruction files for AI-assisted development. These markdown files provide context to agents and skills for generating:
- Components following VXA patterns
- Proper TypeScript types
- Tailwind classes matching the design system
- Sitecore rendering definitions

---

## Component Architecture

VXA components follow a strict, predictable pattern to ensure consistency and maintainability.

### Component Structure Overview

Every VXA component consists of multiple files, each serving a specific purpose:

1. **Props File** (`.props.ts`) - TypeScript type definitions
2. **Variant Files** (`.tsx`) - Visual/functional variations
3. **Main Component File** (`.tsx`) - Exports with Sitecore context
4. **Mock File** (`.mock.tsx`) - Test data for Storybook
5. **Story File** (`.stories.tsx`) - Storybook visualization
6. **Dictionary File** (`.dictionary.ts`) - Localization keys (optional)

### Props Pattern (Three-Part Structure)

Props follow a three-part pattern: **Params**, **Fields**, **Props**.

```typescript
// ComponentName.props.ts
import { ComponentProps } from '@/lib/component-props';
import { TextField, ImageField, LinkField } from '@sitecore-content-sdk/nextjs';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';
import { EnumValues } from '@/enumerations/generic.enum';

// 1. Params - Rendering parameters (styles, color scheme, etc.)
export type ComponentNameParams = {
  params: {
    colorScheme?: EnumValues<typeof ColorScheme>;
    styles?: string;
    [key: string]: any;
  };
};

// 2. Fields - Component data fields
// Layout Service pattern:
export type ComponentNameFields = {
  fields?: {
    title?: TextField;
    description?: RichTextField;
    image?: ImageField;
    link?: LinkField;
  };
};

// OR GraphQL pattern (for complex data relationships):
export type ComponentNameFields = {
  fields?: {
    data: {
      datasource: {
        title?: { jsonValue: TextField };
        description?: { jsonValue: RichTextField };
        image?: { jsonValue: ImageField };
        link?: { jsonValue: LinkField };
      };
      externalFields?: {
        pageTitle?: { jsonValue: TextField };
      };
    };
  };
};

// 3. Props - Combined type
export type ComponentNameProps = ComponentProps & ComponentNameFields & ComponentNameParams;
```

**When to use Layout Service vs GraphQL:**
- **Layout Service**: Most components. Use when datasource has NO fields but managed items have fields, OR when datasource has fields but NO managed items.
- **GraphQL**: Use when datasource has BOTH fields AND managed items (requires complex parent-child queries).

### Variant Pattern

Variants contain the actual rendering logic and JSX:

```typescript
// variants/ComponentNameDefault.tsx
import React from 'react';
import { Text, RichText } from '@sitecore-content-sdk/nextjs';
import { NoDataFallback } from '@/components/vxa/ui/fallback/NoDataFallback';
import { ComponentNameProps } from '../ComponentName.props';
import { cn } from '@/lib/utils';
import { getColorClassNamesCva } from '@/lib/color-scheme';

export const ComponentNameDefault: React.FC<ComponentNameProps> = (props) => {
  const { params, fields, isPageEditing = false } = props;
  
  // Apply color scheme using CVA utility
  const colorScheme = params?.colorScheme;
  const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
  
  // Early validation
  if (!fields) {
    return <NoDataFallback componentName="ComponentNameDefault" isPageEditing={isPageEditing} />;
  }
  
  return (
    <section
      data-component="ComponentNameDefault"
      className={cn(
        '@container max-w-480 rounded-default mx-auto p-6 w-full',
        bgClass,
        textClass,
        params?.styles
      )}
    >
      {/* Required fields don't need conditional checks */}
      <Text field={fields.title} className="text-heading-b-fluid leading-heading-b font-semibold mb-4" />
      
      {/* Optional fields with page editing support */}
      {(!!fields.description?.value || isPageEditing) && (
        <RichText field={fields.description} className="text-body-base-fluid leading-body-base mb-6" />
      )}
      
      {(!!fields.image?.value?.src || isPageEditing) && (
        <ImageWrapper 
          field={fields.image}
          className="w-full h-auto object-cover rounded-lg"
        />
      )}
    </section>
  );
};
```

### Main Component Pattern

The main component exports variants with Sitecore page context:

```typescript
// ComponentName.tsx
import { useSitecore } from '@sitecore-content-sdk/nextjs';
import { ComponentNameProps } from './ComponentName.props';
import { ComponentNameDefault } from './variants/ComponentNameDefault';
import { ComponentNameVariantName } from './variants/ComponentNameVariantName';

/**
 * ComponentName - Brief description
 */
export const Default: React.FC<ComponentNameProps> = (props) => {
  const { page } = useSitecore();
  const isPageEditing = page?.mode?.isEditing ?? false;

  return <ComponentNameDefault {...props} isPageEditing={isPageEditing} />;
};

// Additional variants
export const VariantName: React.FC<ComponentNameProps> = (props) => {
  const { page } = useSitecore();
  const isPageEditing = page?.mode?.isEditing ?? false;

  return <ComponentNameVariantName {...props} isPageEditing={isPageEditing} />;
};
```

### Mock Data Pattern

Mock files provide realistic test data for Storybook:

```typescript
// ComponentName.mock.tsx
import { ComponentNameProps } from './ComponentName.props';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';

export const defaultMockData: ComponentNameProps = {
  rendering: {
    uid: '{00000000-0000-0000-0000-000000000000}',
    componentName: 'ComponentName',
    dataSource: '/',
  },
  fields: {
    title: { value: 'Example Title' },
    description: { value: '<p>Example description.</p>' },
    image: {
      value: {
        src: 'https://picsum.photos/id/123/800/600',
        alt: 'Example image',
        width: 800,
        height: 600
      }
    },
    link: {
      value: {
        href: '/learn-more',
        text: 'Learn More',
        target: '_self'
      }
    }
  }
};

// Theme variations for Storybook
export const primarySchemeMockData: ComponentNameProps = {
  ...defaultMockData,
  rendering: { 
    ...defaultMockData.rendering, 
    params: { colorScheme: ColorScheme.PRIMARY }
  },
};

export const secondarySchemeMockData: ComponentNameProps = {
  ...defaultMockData,
  rendering: { 
    ...defaultMockData.rendering, 
    params: { colorScheme: ColorScheme.SECONDARY }
  },
};
```

### Story Pattern

Storybook stories for component documentation and testing:

```typescript
// ComponentName.stories.tsx
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ComponentNameDefault } from './variants/ComponentNameDefault';
import {
  defaultMockData,
  primarySchemeMockData,
  secondarySchemeMockData,
} from './ComponentName.mock';

const meta: Meta<typeof ComponentNameDefault> = {
  title: 'Components/ComponentName',
  component: ComponentNameDefault,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof ComponentNameDefault>;

export const Default: Story = { args: { ...defaultMockData } };
export const PrimaryTheme: Story = { args: { ...primarySchemeMockData } };
export const SecondaryTheme: Story = { args: { ...secondarySchemeMockData } };
```

### Component Registration

**Critical:** After creating a new component, you must manually register it in the component map:

```typescript
// src/lib/component-map.ts
import * as ComponentName from '@/components/vxa/component-name/ComponentName';

const componentMap = new Map<string, React.ComponentType<any>>();

// Add your component
componentMap.set('ComponentName', ComponentName.Default);

// Add variants if they exist
componentMap.set('ComponentName-VariantName', ComponentName.VariantName);

export default componentMap;
```

**Why this is required:** Sitecore uses this map to render components dynamically based on their names in the CMS.

---

## Design System & Theming

### Theme Architecture

VXA uses a **CSS-only Tailwind v4 configuration** with design tokens mapped from Figma.

#### How It Works

1. **Figma Design Tokens** → Export via TokenSync plugin to `tokens.json`
2. **VXA TokenSync Script** → Converts `tokens.json` to theme CSS files
3. **CSS Variables** → Defined with `--vxa-*` prefix in theme files
4. **Tailwind Utilities** → Mapped from CSS variables via `inline.css`
5. **Components** → Use Tailwind classes that reference design tokens

#### Theme File Structure

```
src/styles/
├── globals.css              # Entry point, imports all themes
└── themes/
    ├── brand-a.css          # Light mode for brand A
    ├── brand-a-dark.css     # Dark mode for brand A
    ├── brand-b.css          # Light mode for brand B (multi-brand)
    ├── brand-b-dark.css     # Dark mode for brand B
    └── inline.css           # Maps VXA vars to Tailwind tokens
```

#### CSS Variable Naming Convention

All VXA CSS variables use the `--vxa-*` prefix:

```css
/* Example: brand-a.css */
.brand-a, html:has(.brand-a) {
  /* Colors */
  --vxa-color-primary: oklch(57.71% 0.2152 27.33);
  --vxa-color-primary-foreground: oklch(100% 0 0);
  --vxa-color-secondary: oklch(92.88% 0.0126 255.51);
  
  /* Typography */
  --vxa-font-size-base: 20px;
  --vxa-font-size-lg: 24px;
  --vxa-font-weight-semibold: 600;
  
  /* Spacing */
  --vxa-spacing-4: 1rem;
  --vxa-spacing-6: 1.5rem;
  
  /* Border radius */
  --vxa-border-radius-default: 0.25rem;
  --vxa-border-radius-lg: 0.5rem;
}
```

#### Mapping to Tailwind

The `inline.css` file maps VXA variables to Tailwind's internal tokens:

```css
/* inline.css */
@theme inline {
  --color-primary: var(--vxa-color-primary);
  --color-primary-foreground: var(--vxa-color-primary-foreground);
  --font-size-base: var(--vxa-font-size-base);
  --spacing-4: var(--vxa-spacing-4);
}
```

This allows you to use standard Tailwind classes that automatically reference design tokens:

```tsx
<div className="bg-primary text-primary-foreground p-4 rounded-default">
  {/* Uses --vxa-color-primary, --vxa-color-primary-foreground, 
       --vxa-spacing-4, and --vxa-border-radius-default */}
</div>
```

### Color Scheme System

VXA uses a centralized color scheme enumeration with CVA (Class Variance Authority) for consistent theming.

#### Using Color Schemes in Components

```typescript
import { getColorClassNamesCva } from '@/lib/color-scheme';
import { ColorScheme } from '@/enumerations/ColorScheme.enum';

const MyComponent: React.FC<MyComponentProps> = (props) => {
  const colorScheme = props.params?.colorScheme;
  const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
  
  return (
    <section className={cn('@container', bgClass, textClass)}>
      {/* Content */}
    </section>
  );
};
```

**Never create custom theme enumerations.** Always use the existing `ColorScheme` enum from `@/enumerations/ColorScheme.enum`.

### Responsive Typography

VXA uses CSS `clamp()` fluid typography. Font sizes scale continuously between the `sm` (44rem) and `xl` (80rem) breakpoints using a two-class pattern.

#### Two-Class Pattern (Required)

Always apply a fluid size class and its paired line-height class together:

```tsx
<h1 className="text-heading-a-fluid leading-heading-a font-bold">
  Hero Heading
</h1>
<p className="text-body-base-fluid leading-body-base">
  Body text
</p>
```

Available fluid pairs:

| Tailwind Class | Line Height Class | Use For |
|---|---|---|
| text-heading-a-fluid | leading-heading-a | H1, hero headings |
| text-heading-b-fluid | leading-heading-b | H2 headings |
| text-heading-c-fluid | leading-heading-c | H3 headings |
| text-body-lg-fluid | leading-body-lg | Lead / large body |
| text-body-base-fluid | leading-body-base | Standard body text |
| text-body-sm-fluid | leading-body-sm | Small text, labels, captions |

**Never use non-project Tailwind text classes** (e.g. bare `text-sm`/`text-xl`) on visible content. Use the project's typography classes from `typography.instructions.md`.

### Container Queries

VXA uses container queries for component-level responsive design:

```tsx
<section className="@container">
  <h2 className="text-heading-b-fluid leading-heading-b">
    {/* Responds to container size, not viewport */}
  </h2>
</section>
```

**Benefits:**
- Components adapt based on their container, not just viewport
- Reusable components work in narrow and wide contexts
- Better composability and flexibility

### Multi-Brand Support

VXA supports multiple brands and themes using class-based theme switching:

```tsx
// Apply brand theme at app level
<html className="brand-a">
  {/* All components use brand-a theme */}
</html>

// Switch to dark mode
<html className="brand-a dark">
  {/* All components use brand-a dark theme */}
</html>

// Switch to different brand
<html className="brand-b">
  {/* All components use brand-b theme */}
</html>
```

Theme classes cascade to all children and apply to portals/popovers via `html:has(.brand-a)` selector.

---

## Development Workflow

### Primary Workflow: `@Development` Agent (Recommended)

The `@Development` agent is the primary entry point for all development work. It runs a Jira-first pipeline — every build begins with Jira tickets that produce requirements, Sitecore items, and Next.js code.

#### How it works

1. **Start the agent** in VS Code Copilot Chat by invoking `@Development`
2. **The agent runs a preflight check** — verifies Sitecore CLI, project dependencies, MCP connections (Jira required, Figma/Confluence config-only), and Jira project key
3. **Choose a work scope:**

| Scope | Input | Description |
|-------|-------|-------------|
| **Single ticket** | One Jira key (e.g., `DRXMC-42`) | Build Sitecore items + Next.js code from one ticket |
| **Multiple tickets** | Multiple keys (e.g., `DRXMC-42 DRXMC-45 DRXMC-109`) | Dependency-ordered build of a ticket set |
| **Project Management** | Path to analysis JSON | Process a pre-analyzed project, building tickets in dependency order |

4. **The agent dispatches each ticket** to the `jira-ticket-developer` skill, which:
   - Classifies the ticket (component, page, or enumeration)
   - Gathers variables from the ticket fields
   - Detects Figma URLs and Confluence references
   - Routes to the appropriate skill (`xmc-component`, `xmc-page`, `xmc-enumeration`)
   - If the ticket has a Figma URL, dispatches to `figma-developer` for visual implementation
5. **Session close** — when you accept the changes, the agent runs a `session-retrospective` to capture learnings and update project docs

#### On-demand capabilities

These are available at any point during a session:

- **Theme generation** — extract Figma design tokens and generate Tailwind v4 theme CSS
- **Accessibility audit** — review components or pages for WCAG 2.1/2.2 compliance

See [Jira Ticket Developer Guide](./AI_JIRA_TICKET_DEVELOPER.md) and [Figma Developer Guide](./AI_FIGMA_DEVELOPER.md) for skill-level details.

### Alternative Workflows

#### Manual Component Generation (VXA CLI)

Use the VXA CLI when working without Jira tickets:

```bash
npm run vxa -- GenerateComponent
```

Follow the prompts to enter component name, select type, choose data model, add fields and parameters, and generate variant names.

#### Legacy Scaffold (Deprecated)

```bash
npm run scaffold ComponentName
```

**Note:** This method is deprecated in favor of the `@Development` agent workflow.

### Component File Creation Order

Create files in this order to ensure proper dependencies:

1. Dictionary file (if applicable)
2. Props file
3. Mock file
4. Managed item files (if applicable)
5. Sub-component files (if applicable)
6. Variant files
   - Default variant (always required)
   - Additional variants as needed
7. Hooks (if applicable)
8. Utilities (if applicable)
9. Main component file
10. Story file

### Registering Components

After creating a component, **manually update the component map**:

```typescript
// src/lib/component-map.ts
import * as MyNewComponent from '@/components/vxa/my-new-component/MyNewComponent';

// Add to map
componentMap.set('MyNewComponent', MyNewComponent.Default);

// Add variants if they exist
componentMap.set('MyNewComponent-VariantName', MyNewComponent.VariantName);
```

### Dictionary Keys and Localization

VXA uses a decoupled approach for dictionary terms:

```typescript
// ComponentName.dictionary.ts
export const ComponentNameDictionaryKeys = {
  searchPlaceholder: 'componentName_searchPlaceholder',
  submitButton: 'componentName_submitButton',
  errorMessage: 'componentName_errorMessage',
};
```

Use in components with the `useTranslate` hook:

```typescript
import { useTranslate } from '@/hooks/use-translate';
import { ComponentNameDictionaryKeys } from '../ComponentName.dictionary';

const MyComponent = () => {
  const searchPlaceholder = useTranslate(
    ComponentNameDictionaryKeys.searchPlaceholder,
    'Search...'
  );
  
  return <input placeholder={searchPlaceholder} />;
};
```

**Key naming convention:** `componentName_fieldOrFeatureName`

### Running Storybook

Develop and test components in isolation:

```bash
npm run storybook
```

- Verify components render correctly with all theme variations
- Test responsive behavior
- Check accessibility with built-in a11y addon
- Document component usage and variants

### Building and Linting

**Before pushing code**, always run:

```bash
# Run ESLint
npm run lint

# Or build (includes linting)
npm run build
```

**This is strongly encouraged to avoid breaking higher environments.**

### Connected Mode (Against Sitecore)

Run the app against a live Sitecore instance:

```bash
npm run start:connected
```

Ensure environment variables are set in `.env.local` (get values from XM Cloud Deploy App):

```env
SITECORE_API_HOST=https://your-instance.sitecorecloud.io
SITECORE_API_KEY=your-api-key
GRAPH_QL_ENDPOINT=https://your-instance.sitecorecloud.io/api/graphql/v1
```

---

## Best Practices

### TypeScript

- **Never use `any` type** – Use proper TypeScript types
- **Required fields** – Don't use `?` for required fields in props
- **Field objects** – Use Content SDK field types (`TextField`, `ImageField`, etc.)
- **Enum values** – Use `EnumValues<typeof MyEnum>` for type-safe enums

### Styling

- **Use fluid typography pairs** – use the project's typography classes from `typography.instructions.md`, not bare `text-*`
- **Apply container queries** – Use `@container` for responsive components
- **Color schemes** – Use `getColorClassNamesCva()` utility
- **Mandatory classes:**
  ```typescript
  className="@container max-w-480 rounded-default"
  ```
- **Avoid arbitrary values** – Use design system tokens (e.g., `max-w-480` not `max-w-[800px]`)

### Component Patterns

- **Early validation** – Check for null fields and return `<NoDataFallback>` early
- **Page editing support** – Use `isPageEditing` prop to show empty fields in Sitecore editor
- **Field validation** – Use `!!field?.value || isPageEditing` for optional fields
- **Destructure fields** – Extract fields at the top for cleaner JSX
- **Use Content SDK components** – Use `<Text>`, `<RichText>`, `<ImageWrapper>` for field rendering

### Field Validation Example

```typescript
const MyComponent: React.FC<MyComponentProps> = (props) => {
  const { fields, params, isPageEditing = false } = props;
  
  // Early validation
  if (!fields) {
    return <NoDataFallback componentName="MyComponent" isPageEditing={isPageEditing} />;
  }
  
  // Destructure for cleaner access
  const { title, description, image, link } = fields;
  
  return (
    <section>
      {/* Required field - no conditional */}
      <Text field={title} />
      
      {/* Optional field - conditional with page editing support */}
      {(!!description?.value || isPageEditing) && (
        <RichText field={description} />
      )}
      
      {/* Optional field with nested value check */}
      {(!!image?.value?.src || isPageEditing) && (
        <ImageWrapper field={image} />
      )}
    </section>
  );
};
```

### Page Editing Mode

Sitecore has multiple page modes:

```typescript
const { page } = useSitecore();

const isNormal = page?.mode?.isNormal ?? true;
const isEditing = page?.mode?.isEditing ?? false;
const isPreview = page?.mode?.isPreview ?? false;
const isDesignLibrary = page?.mode?.isDesignLibrary ?? false;

// Common patterns
const isPageEditing = page?.mode?.isEditing ?? false;
const showEditingFeatures = page?.mode?.isEditing ?? false;
const useSitecoreRendering = page?.mode?.isEditing || page?.mode?.isPreview;
```

**When in editing mode:**
- Render all fields even if empty (so authors can edit them)
- Show placeholder text for empty fields
- Handle react controls differently (e.g., show carousel items as a list)
- Don't wrap fields in links (prevents field selection)

### Accessibility

- **Color contrast** – Maintain minimum 4.5:1 ratio for text
- **Use semantic HTML** – Use proper heading hierarchy, `<nav>`, `<article>`, etc.
- **ARIA labels** – Add for icon buttons and interactive elements
- **Keyboard navigation** – Ensure all interactive elements are keyboard accessible
- **`prefers-reduced-motion`** – Respect user motion preferences in animations

### Performance

- **Use Next.js Image** – Use `<ImageWrapper>` or Next.js `<Image>` for optimized images
- **Lazy load** – Defer non-critical content
- **Minimize bundle size** – Avoid unnecessary dependencies
- **React memoization** – Use `useMemo` and `useCallback` for expensive operations

---

## Troubleshooting

### TokenSync Issues

**Problem:** Theme files not generated or invalid CSS

**Solution:**
1. Verify `tokens.json` is valid JSON
2. Run TokenSync again: `npm run vxa -- TokenSync`
3. Check `inline.css` for valid CSS syntax
4. Ensure all required token categories exist (colors, typography, spacing)

### MCP Connection Failures

**Problem:** Figma/Jira MCP not connecting

**Solution:**
1. Verify API tokens are correct
2. Regenerate tokens if expired
3. Re-enter credentials in VS Code MCP settings
4. Restart VS Code

### Component Not Rendering in Sitecore

**Problem:** Component doesn't appear in Sitecore or throws errors

**Solution:**
1. Verify component is registered in `component-map.ts`
2. Check component name matches exactly (case-sensitive)
3. Ensure Sitecore rendering definition exists
4. Verify datasource template is correct

### Styling Not Applied

**Problem:** Component doesn't use design system colors/fonts

**Solution:**
1. Verify theme CSS files are generated correctly
2. Check `globals.css` imports all theme files
3. Use `text-{name} leading-{name}` class pairs for tailwind typography tokens that doesn't have line-height included
4. Ensure CVA color scheme utility is applied: `getColorClassNamesCva()`

### Build Errors

**Problem:** TypeScript or linting errors on build

**Solution:**
1. Run `npm run lint` to see all errors
2. Fix TypeScript errors (check for `any` types, missing props)
3. Ensure all imports are correct
4. Verify component files follow naming conventions

### Storybook Errors

**Problem:** Stories don't render or show incorrect data

**Solution:**
1. Verify mock data structure matches props
2. Check for missing required fields in mock data
3. Ensure story imports correct variant component
4. Test component in isolation outside Storybook

---

## Additional Resources

### Documentation

- [Jira Ticket Developer Guide](./AI_JIRA_TICKET_DEVELOPER.md) – Build VXA components from Jira tickets with automatic Figma integration
- [Figma Developer Guide](./AI_FIGMA_DEVELOPER.md) – Implement Figma designs, sync tokens, generate themes
- [AI Component Extraction Guide](./AI_COMPONENT_EXTRACTION.md) – Extract VXA component specs from a live site
- [Next.js Guidelines](../.github/instructions/component-files/nextjs-guidelines.instructions.md) – Component generation standards
- [Figma Integration](../.github/instructions/tools/figma.instructions.md) – Design token reference
- [Tailwind Architecture](../.github/instructions/design/tailwind.instructions.md) – Theme system details
- [Jira Integration](../.github/instructions/tools/jira.instructions.md) – Ticket interpretation guide
- [Sitecore Renderings](../.github/instructions/content-system/xmc-renderings.instructions.md) – Backend setup
- [VXA CLI](../packages/cli/README.md) – CLI tool documentation

### File Templates

- [Props File](../.github/instructions/component-files/nextjs-file-props.instructions.md)
- [Variant File](../.github/instructions/component-files/nextjs-file-variant.instructions.md)
- [Main Component](../.github/instructions/component-files/nextjs-file-main-component.instructions.md)
- [Mock File](../.github/instructions/component-files/nextjs-file-mock.instructions.md)
- [Story File](../.github/instructions/component-files/nextjs-file-story.instructions.md)
- [Dictionary File](../.github/instructions/component-files/nextjs-file-dictionary.instructions.md)
- [Hooks](../.github/instructions/component-files/nextjs-file-hooks.instructions.md)
- [Utilities](../.github/instructions/component-files/nextjs-file-utilities.instructions.md)

### External Resources

- [Sitecore XM Cloud Docs](https://doc.sitecore.com/xmc/en/developers/xm-cloud/)
- [Next.js Documentation](https://nextjs.org/docs)
- [Tailwind CSS v4 Docs](https://tailwindcss.com/docs)
- [Radix UI](https://www.radix-ui.com/)
- [Storybook](https://storybook.js.org/docs)

---

## Summary Checklist

When starting a new project, complete these steps:

- [ ] Clone repository and install dependencies
- [ ] Set up Jira MCP with API token
- [ ] Set up Figma MCP with personal access token
- [ ] Export design tokens from Figma using TokenSync plugin
- [ ] Save exported JSON to `headapps/nextjs-content-sdk/tokens.json`
- [ ] Run `npm run vxa -- TokenSync` to generate theme files
- [ ] Verify `inline.css` contains valid CSS
- [ ] Update instruction files (`.github/instructions/tools/figma.instructions.md`) with project tokens
- [ ] Update project metadata in `package.json` files
- [ ] Update Sitecore configuration in `sitecore.config.ts`
- [ ] Start dev server and verify theme is applied
- [ ] Launch Storybook and verify components work with new theme
- [ ] Run `@Development` agent to build first ticket
- [ ] Run `npm run build` to verify everything compiles
- [ ] Set up connected mode environment variables for Sitecore integration

---

**Questions or issues?** Refer to the [instruction files](../.github/instructions/) or ask in your team's Slack channel.
