# Next.js Storybook File Generation
Stories reference variant component directly. Mock data is imported from a separate mock data file. Each story represents a different variant of the component, allowing for easy visualization and testing of various states and themes.

## Import Statements

### Example : Required Imports
The story files needs to import the necessary types from Storybook as well as the specific component variant being showcased.
```typescript
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ComponentNameDefault } from './variants/ComponentNameDefault';
```

### Example : Mock Data Imports
Each story imports mock data from a dedicated mock data file. This keeps the story definitions clean and focused on the component variants.
```typescript
import {
  defaultMockData,
  primarySchemeMockData,
  secondarySchemeMockData,
  accentSchemeMockData,
  noDescriptionMockData,
} from './ComponentName.mock';
```

## Story Definition
Stories are defined using the `Meta` and `StoryObj` types from Storybook. The `meta` object contains metadata about the component, including its title, the component itself, and any parameters such as layout settings.

### Example: Story Structure
```typescript
const meta: Meta<typeof ComponentNameDefault> = {
  title: 'Components/ComponentName',
  component: ComponentNameDefault,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof ComponentNameDefault>;
```

## Story Variants
Each story variant is created by exporting a constant that defines the arguments (`args`) for that specific variant. This allows for easy customization and testing of different component states.

### Example: Stories with Theme Variations
```typescript
// Include all color scheme variations
export const Default: Story = { args: { ...defaultMockData } };
export const PrimaryTheme: Story = { args: { ...primarySchemeMockData } };
export const SecondaryTheme: Story = { args: { ...secondarySchemeMockData } };
export const AccentTheme: Story = { args: { ...accentSchemeMockData } };
export const NoDescription: Story = { args: { ...noDescriptionMockData } };
```

## FigmaDefault Story

When a Figma design is available for the component, include a `FigmaDefault` story that reproduces the component exactly as it appears in the Figma design — using the same images, text, and configuration shown in Figma. This story is the reference point for visual QA and design parity testing.

The `FigmaDefault` story uses a dedicated mock (e.g., `figmaDefaultMockData`) where every field value is populated to match Figma exactly: real image URLs from the design, the exact copy from the design, and the same parameter configuration (color scheme, variant, etc.) shown in the primary Figma frame.

### Example: FigmaDefault Story
```typescript
import { figmaDefaultMockData } from './ComponentName.mock';

/**
 * Matches the primary Figma design frame — use for visual QA against the Figma spec.
 */
export const FigmaDefault: Story = {
  args: {
    ...figmaDefaultMockData,
  },
};
```

**Rules:**
- `FigmaDefault` should always be the **first** named export after `Default`
- The mock data must reflect the **actual content from the Figma design** (not generic placeholder text)
- If the Figma design shows a specific color scheme or variant, set it in the mock params
