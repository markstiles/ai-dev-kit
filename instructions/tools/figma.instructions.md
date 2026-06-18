# Figma Design System for a Velir Experience Accelerator (VXA) Project

This document serves as a reference for mapping Figma design tokens to CSS variables and Tailwind utility classes in the Velir Experience Accelerator (VXA) project. Use this reference when creating or modifying components to ensure consistency with the design system.

The VXA design system implements a token-based approach where:

- Figma design tokens are mapped to CSS variables with the `--vxa-*` prefix
- These CSS variables are then mapped to Tailwind utility classes through the `inline.css` file
- When creating components, use the Tailwind utility classes to apply design tokens

## Styling Guide
This document outlines the styling conventions and best practices for implementing Figma designs in a Velir Experience Accelerator (VXA) project using Tailwind CSS and CSS variables.

### Styling Approaches
- This project uses Tailwind v4+ with CSS-only configuration
- Prefer Tailwind for styling, some projects may use CSS modules but should rarely be needed
- Use design system tokens defined as CSS variables
- Implement responsive designs using Tailwind container queries
- Follow mobile-first approach for all components

### Tailwind and CSS Configuration
- This project uses Tailwind v4.0+ and PostCSS v8.0+
- All theme configuration is done in the `/styles` directory
- Use CSS variables defined in `/styles` directory for:
  - Color schemes (`.bg-primary .text-primary-foreground`, `.bg-secondary .text-secondary-foreground`, `.bg-accent .text-accent-foreground` etc.)
  - Typography scales — use the **two-class pattern**: `text-{name} leading-{name}` (e.g., `text-heading-a leading-heading-a`) unless the class includes line-height automatically (check generated docs)
  - Spacing units follow Tailwind's spacing scale (e.g., `p-4`, `m-2`, `space-y-4`)
- Apply Tailwind classes that reference these CSS variables following the shadcn/UI pattern
  - example: `bg-primary text-primary-foreground` for background color
- Follow mobile-first responsive approach using Tailwind breakpoint prefixes

### Container Queries
- Use container queries for responsive elements with `@container` class
- Define appropriate breakpoints for component-specific responsive behavior
- Nested components should use their own container query context

### Responsive Design Best Practices
- Start with mobile layout and progressively enhance for larger screens
- Use Tailwind's responsive prefixes (sm:, md:, lg:, xl:) consistently
- Ensure all components function and look good across all breakpoints
- Test on various device sizes and orientations

### Component-Specific Styling
- Use Tailwind's utility classes for component-specific style
- Ensure sufficient contrast for accessibility

### Animation & Transitions
- Use CSS variables for animation durations and timing functions
- Keep animations subtle and performance-oriented
- Use `prefers-reduced-motion` media query for accessibility
- Implement animation with Tailwind's transition utilities when possible

### Accessibility Color Requirements
- Maintain a minimum color contrast ratio of 4.5:1 for text
- Use the design system's color tokens which are designed for accessibility
- Avoid conveying information through color alone
- Test color combinations with accessibility tools

## Bootstrapping Tailwind Configuration from Figma
1. Provide Copilot with a Figma URL (must include filekey and nodeid) or a design token JSON file.
2. For a more thorough tailwind css configuration, provide additional nodeids as needed.
3. Copilot will generate the required Tailwind CSS files.
   - **Best Practice:** Use the `@Development` agent in **Theme generation** mode for this task.
4. This process can be repeated at any time to re-bootstrap or update the theme.

!important: Only use CSS-based Tailwind config. Do not generate or use tailwind.config.js or .cjs files.

## Figma Variable Sync During Component Generation
- Every time a Figma file (with filekey and nodeid) is referenced ask if I would like to sync my tailwind config.
  Steps to sync tailwind css with figma:
    1. Copilot must run the `get_variable_defs` Figma MCP tool to extract all defined variables.
    2. Copilot must check that all variables are present in the Tailwind configuration.
    3. Any missing variables should be flagged or added to ensure the Tailwind config is always up to date with Figma.
- This ensures design fidelity and reduces drift between design and implementation.

## Design Tokens

> **Project-specific values** — color, typography, spacing, and container tokens change per project. Always source the correct values from the project's instruction files in the `instructions/` directory rather than relying on any hardcoded defaults:
>
> | Token category | Instruction file |
> |---|---|
> | Colors | `instructions/design-system/colors.instructions.md` |
> | Typography | `instructions/design-system/typography.instructions.md` |
> | Spacing | `instructions/design-system/spacing.instructions.md` |
> | Components & containers | `instructions/design-system/components.instructions.md` |
>
> If a file does not yet exist for a category, consult the generated theme CSS in `/headapps/nextjs-content-sdk/src/styles/themes/` and the `inline.css` mapping as the source of truth.

## Color System

Refer to `instructions/design-system/colors.instructions.md` for the full project color token reference (primary, secondary, accent, UI, and feedback colors) including Figma tokens, CSS variables, Tailwind classes, and OKLCH values.

The general token-to-class pattern follows:

| CSS Variable prefix | Tailwind class prefix | Example |
|---|---|---|
| `--vxa-color-primary` | `bg-primary` / `text-primary-foreground` | Primary backgrounds and text |
| `--vxa-color-secondary` | `bg-secondary` / `text-secondary-foreground` | Secondary backgrounds and text |
| `--vxa-color-accent` | `bg-accent` / `text-accent-foreground` | Accent highlights |
| `--vxa-color-background` | `bg-background` | Page backgrounds |
| `--vxa-color-foreground` | `text-foreground` | General text |
| `--vxa-color-border` | `border-border` | Borders |
| `--vxa-color-muted` | `bg-muted` / `text-muted-foreground` | Muted elements |
| `--vxa-color-destructive` | `bg-destructive` | Error states |

## Typography

Refer to `instructions/design-system/typography.instructions.md` for the full project typography token reference including fluid font sizes, line heights, font weights, and font families.

### Fluid Font Size Pattern

VXA uses a CSS `clamp()` fluid typography system. Font size tokens are stored in Figma as `-min`/`-max` FLOAT pairs under `fontSize/`, paired with a single `lineHeight/` value. The project instruction file lists all available scale steps.

```html
<h1 class="text-heading-a-fluid">Heading</h1>
<p class="text-body-base-fluid">Body text</p>
```

**IMPORTANT**: Use the project's typography classes from `instructions/design-system/typography.instructions.md`. Not all classes include line-height automatically — check the generated docs. Never use bare `text-sm`, `text-xl`, or other non-project Tailwind text sizes.

### Font Weight Pattern

Font weights map to standard Tailwind weight utilities via `--vxa-font-weight-*` variables (`font-light`, `font-normal`, `font-medium`, `font-semibold`, `font-bold`, `font-extrabold`).

## Spacing

Refer to `instructions/design-system/spacing.instructions.md` for the full project spacing scale used for margin, padding, gap, etc.

Spacing tokens follow the `--vxa-spacing-*` convention and map directly to standard Tailwind spacing utilities (e.g., `p-4`, `m-2`, `gap-6`). The instruction file lists all available steps and their pixel/rem equivalents for the current project.

## Border Radius

Refer to `instructions/design-system/components.instructions.md` for the full project border radius, container, and component token reference.

The general radius pattern:

| CSS Variable | Tailwind Class |
|---|---|
| `--vxa-radius-none` | `rounded-none` |
| `--vxa-radius-sm` | `rounded-sm` |
| `--vxa-radius-default` | `rounded-default` |
| `--vxa-radius-md` | `rounded-md` |
| `--vxa-radius-lg` | `rounded-lg` |
| `--vxa-radius-xl` | `rounded-xl` |
| `--vxa-radius-2xl` | `rounded-2xl` |
| `--vxa-radius-3xl` | `rounded-3xl` |
| `--vxa-radius-full` | `rounded-full` |

## Usage in Components

When creating components, use the Tailwind utility classes that correspond to the design tokens:

```tsx
// Example component using design tokens
<div className="bg-primary text-primary-foreground p-6 rounded-default">
  <h2 className="text-heading-b-fluid leading-heading-b font-semibold">Heading</h2>
  <p className="text-body-base-fluid leading-body-base">Description text</p>
  <button className="bg-secondary text-secondary-foreground px-4 py-2 rounded-md">
    Click Me
  </button>
</div>
```

### Common Patterns

1. **Text Styling**:
   ```tsx
   <h1 className="text-heading-a-fluid leading-heading-a font-bold text-foreground">
     Main Heading
   </h1>
   ```

2. **Button Styling**:
   ```tsx
   <button className="bg-primary text-primary-foreground hover:bg-primary-hover px-4 py-2 rounded-md">
     Submit
   </button>
   ```

3. **Card Styling**:
   ```tsx
   <div className="bg-card text-card-foreground p-6 rounded-lg shadow-md">
     Card Content
   </div>
   ```

4. **Container and Spacing**:
   ```tsx
   <div className="max-w-150 mx-auto p-6 gap-4">
     Container Content
   </div>
   ```

## Task: Adding or Updating a Tailwind Theme
When the user asks to add or modify themes and provides a link to figma:
1. Ask for additional nodeIds to build a more thorough stylesheet.
2. Use Figma MCP to get variables defined in each design (nodeId) provided.
3. Regenerate CSS into headapps/nextjs-content-sdk/src/styles following the existing pattern set up.

## Task: Figma Token Sync
When working with design tokens:
- Use token JSON as the source of truth
- Extract design tokens
- Regenerate CSS into headapps/nextjs-content-sdk/src/styles

## Task: Updating This Reference
This design system reference should be updated whenever:

1. New design tokens are added to Figma
2. CSS variables are modified in the theme files
3. Tailwind configuration changes

To update this file:

1. Extract the latest design tokens from Figma
2. Update the CSS variables in the theme files (e.g., `brand-a.css`)
3. Update the `inline.css` file to map CSS variables to Tailwind utility classes
4. Update this reference document with the new mappings

Always keep this reference in sync with the actual design system implementation to ensure consistent component development.

## Task: Incremental Design System Updates
Whenever a component is generated with a Figma Link get the variables used in the component design with Figma MCP and ensure they are accurately reflected in the stylesheet following the VXA theming pattern.
