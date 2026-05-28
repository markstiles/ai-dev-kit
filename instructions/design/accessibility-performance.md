# Accessibility & Performance Reference

Checklists, patterns, and remediation for VXA components. Read this when auditing a component or when SKILL.md flags an issue.

## Table of Contents
1. [Accessibility Checklist](#accessibility-checklist)
2. [Semantic HTML Patterns](#semantic-html-patterns)
3. [ARIA Patterns](#aria-patterns)
4. [Keyboard Navigation](#keyboard-navigation)
5. [Color & Contrast](#color--contrast)
6. [Performance Checklist](#performance-checklist)
7. [Image Optimization](#image-optimization)
8. [Code Splitting](#code-splitting)
9. [React Optimization](#react-optimization)
10. [Core Web Vitals](#core-web-vitals)

---

## Accessibility Checklist

### Blocking (must fix before shipping)

- [ ] All `<img>` / `<ImageWrapper>` have meaningful `alt` text, or `alt=""` if decorative
- [ ] All interactive elements have an accessible name (visible label, `aria-label`, or `aria-labelledby`)
- [ ] Heading hierarchy is sequential — no skipping levels (`h1` → `h2` → `h3`, never `h1` → `h4`)
- [ ] Color is not the only way to convey information (error states, required fields, active states)
- [ ] All `<input>`, `<select>`, `<textarea>` elements have an associated `<label htmlFor="...">` or `aria-label`
- [ ] Focus is visible on keyboard navigation (use `focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`)
- [ ] Page can be navigated and operated using keyboard only

### Warnings (flag and ask)

- [ ] Accordion/disclosure toggle has `aria-expanded` and `aria-controls`
- [ ] Auto-playing content (carousels, animations) has a pause control (WCAG 2.2.2)
- [ ] Color contrast ratio ≥ 4.5:1 for normal text, ≥ 3:1 for large text (18px+ or 14px+ bold)
- [ ] `prefers-reduced-motion` respected — avoid `transition-all`, complex animations without media query guard
- [ ] Live regions (`aria-live`) present for dynamic status updates
- [ ] Complex widgets (tabs, combobox, tree) implement full ARIA pattern

---

## Semantic HTML Patterns

Use the most specific semantic element available. This gives screen readers structural context for free.

```tsx
// Page structure landmarks
<header>      // Site header / component header
<nav>         // Navigation lists
<main>        // Primary page content
<aside>       // Related/supplementary content
<footer>      // Site footer / component footer
<section>     // Thematic grouping (use with heading)
<article>     // Self-contained content item (card, post, event)

// Content elements
<h1>–<h6>     // Headings — maintain hierarchy within each component
<p>           // Paragraphs
<ul> / <ol>   // Lists of items
<figure> / <figcaption>  // Images with captions
<blockquote>  // Quoted content
<time dateTime="2024-01-15">January 15, 2024</time>

// Interactive
<button type="button">  // Triggers an action (not navigation)
<a href="/path">        // Navigation to a URL
```

### Heading hierarchy in VXA

Each component typically owns one heading level. The page determines `h1` — components should default to `h2` but accept the level as a rendering param when nesting matters.

```tsx
// Consider making heading level a rendering param:
export type ComponentNameParams = {
  params?: {
    headingLevel?: 'h1' | 'h2' | 'h3' | 'h4';
    // ...
  };
};

// In variant:
const HeadingTag = (rendering?.params?.headingLevel ?? 'h2') as keyof JSX.IntrinsicElements;
<Text tag={HeadingTag} field={fields.title} className="text-heading-b-fluid font-semibold" />
```

---

## ARIA Patterns

### Accordion / Disclosure

```tsx
<button
  type="button"
  aria-expanded={isOpen}
  aria-controls={`panel-${id}`}
  onClick={() => toggle(id)}
  className="flex w-full items-center justify-between py-4 text-body-base-fluid font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
>
  {label}
  <ChevronIcon className={cn('transition-transform', isOpen && 'rotate-180')} aria-hidden="true" />
</button>

<div
  id={`panel-${id}`}
  role="region"
  aria-labelledby={`trigger-${id}`}
  hidden={!isOpen}
>
  {content}
</div>
```

### Modal / Dialog

```tsx
<dialog
  ref={dialogRef}
  aria-labelledby="dialog-title"
  aria-describedby="dialog-description"
  onClose={handleClose}
>
  <h2 id="dialog-title" className="text-heading-b-fluid font-semibold">Title</h2>
  <p id="dialog-description" className="text-body-base-fluid">Description</p>
  <button type="button" aria-label="Close dialog" onClick={handleClose}>×</button>
</dialog>

// Focus trap on open:
useEffect(() => {
  if (isOpen) dialogRef.current?.showModal();
}, [isOpen]);
```

### Live Region (status announcements)

```tsx
// For dynamic status messages (form submission, search results count)
<div
  role="status"
  aria-live="polite"
  aria-atomic="true"
  className="sr-only"
>
  {statusMessage}
</div>

// For urgent messages (errors, warnings)
<div role="alert" aria-live="assertive" className="sr-only">
  {errorMessage}
</div>
```

### Icon-only buttons

```tsx
<button
  type="button"
  aria-label="Open navigation menu"
  className="..."
>
  <MenuIcon aria-hidden="true" />
</button>
```

---

## Keyboard Navigation

### Focus management

```tsx
// Visible focus ring — apply to all interactive elements
className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"

// Return focus after modal closes
const triggerRef = useRef<HTMLButtonElement>(null);
useEffect(() => {
  if (!isOpen) triggerRef.current?.focus();
}, [isOpen]);

// Move focus into modal on open
const modalRef = useRef<HTMLDivElement>(null);
useEffect(() => {
  if (isOpen) {
    const firstFocusable = modalRef.current?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    firstFocusable?.focus();
  }
}, [isOpen]);
```

### Keyboard event handling for custom widgets

```tsx
onKeyDown={(e) => {
  switch (e.key) {
    case 'Enter':
    case ' ':
      e.preventDefault();
      handleActivate();
      break;
    case 'Escape':
      handleClose();
      break;
    case 'ArrowDown':
      e.preventDefault();
      focusNext();
      break;
    case 'ArrowUp':
      e.preventDefault();
      focusPrev();
      break;
  }
}}
```

### Skip link

```tsx
// In Layout or page root — allows keyboard users to skip nav
<a
  href="#main-content"
  className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-background focus:text-foreground focus:rounded-default focus:ring-2 focus:ring-ring"
>
  Skip to main content
</a>
```

---

## Color & Contrast

### Checking contrast

Use the VXA `getColorClassNamesCva` utility — the color schemes are pre-validated for contrast in the design system. If you use raw color values outside the design system, verify manually:

- Normal text (< 18px regular or < 14px bold): **4.5:1 minimum**
- Large text (≥ 18px regular or ≥ 14px bold): **3:1 minimum**
- UI components and graphical objects: **3:1 minimum**

### Don't rely on color alone

```tsx
// ❌ Bad — color is the only indicator
<span className="text-destructive">Required field</span>

// ✅ Good — icon + color + text
<span className="flex items-center gap-1 text-destructive" role="alert">
  <ErrorIcon aria-hidden="true" className="h-4 w-4" />
  <span>Required field</span>
</span>
```

### Reduced motion

```tsx
// Guard animations against prefers-reduced-motion
className="motion-safe:animate-[fadeIn_0.3s_ease] motion-reduce:animate-none"

// Or in framer-motion:
const prefersReducedMotion = useReducedMotion();
const variants = prefersReducedMotion
  ? { hidden: {}, visible: {} }
  : { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } };
```

---

## Performance Checklist

### Blocking

- [ ] `<ImageWrapper>` used instead of raw `<img>` (Next.js image optimization, prevents CLS)
- [ ] `priority={true}` on above-the-fold / LCP images
- [ ] No `useEffect` without cleanup function returning `() => ...`
- [ ] No accidental server-to-client boundary wrapping static content (unnecessary `"use client"`)

### Warnings

- [ ] Heavy components (video player, chart, map, rich text editor) use `dynamic()` import
- [ ] Lists with many items use `React.memo` on item component
- [ ] `useCallback` used for event handlers passed to child components as props
- [ ] `useMemo` used for expensive computations, not trivial ones
- [ ] `transition-all` replaced with specific property transitions

---

## Image Optimization

```tsx
import { ImageWrapper } from '@/components/vxa/image/ImageWrapper';

// Standard content image
<ImageWrapper
  field={fields.image}
  className="w-full h-auto object-cover rounded-default"
  isPageEditing={isPageEditing}
/>

// Hero / LCP image — add priority
<ImageWrapper
  field={fields.image}
  className="absolute inset-0 object-cover w-full h-full"
  priority={true}
  isPageEditing={isPageEditing}
/>

// Lazy-loaded off-screen image (default behavior — no loading prop needed)
<ImageWrapper
  field={fields.thumbnailImage}
  className="w-full aspect-square object-cover"
  isPageEditing={isPageEditing}
/>
```

**Rules:**
- First image visible on page load → `priority={true}`
- Images in list/grid items → default lazy (no prop)
- Background-style images → use `ImageWrapper` with absolute positioning, not CSS `background-image`
- Placeholder during load → add `wrapperClass="bg-muted animate-pulse"` or use a skeleton

---

## Code Splitting

```tsx
// Dynamic import for client-only or heavy components
import dynamic from 'next/dynamic';

const VideoPlayer = dynamic(
  () => import('@/components/vxa/video/parts/VideoPlayer'),
  {
    loading: () => (
      <div className="w-full aspect-video bg-muted animate-pulse rounded-default" />
    ),
    ssr: false, // Only if component uses browser-only APIs
  }
);

// Use in JSX like a normal component
{(!!fields.videoUrl?.value || isPageEditing) && (
  <VideoPlayer url={fields.videoUrl?.value} />
)}
```

Use dynamic imports when:
- Component is only shown conditionally (modal, drawer, tab panel)
- Component uses a heavy library (video player, rich text editor, chart)
- Component uses browser-only APIs and needs `ssr: false`

---

## React Optimization

```tsx
// React.memo — wrap list items rendered at scale
export const CardItem = React.memo<CardItemProps>(
  ({ title, description, image }) => {
    return (/* ... */);
  }
);

// useMemo — expensive derived data
const sortedItems = useMemo(
  () => [...items].sort((a, b) => a.order - b.order),
  [items]
);

// useCallback — stable handler reference for child props
const handleTabChange = useCallback((tabId: string) => {
  setActiveTab(tabId);
}, []); // empty deps = stable reference

// Cleanup in useEffect — always return cleanup to prevent memory leaks
useEffect(() => {
  const handler = () => setScrolled(window.scrollY > 0);
  window.addEventListener('scroll', handler, { passive: true });
  return () => window.removeEventListener('scroll', handler); // ← required
}, []);
```

---

## Core Web Vitals

### LCP (Largest Contentful Paint) — target < 2.5s
- Mark the hero/primary image with `priority={true}`
- Avoid lazy-loading above-the-fold content
- Use `ImageWrapper` (Next.js optimizes sizing and format automatically)

### CLS (Cumulative Layout Shift) — target < 0.1
- Always set explicit `width` + `height` on images, or use aspect-ratio containers
- Reserve space for async content with skeleton loaders
- Avoid injecting content above existing page content

### INP (Interaction to Next Paint) — target < 200ms
- Keep event handlers fast — defer heavy work with `startTransition` or `setTimeout`
- Avoid synchronous expensive computations in click/keydown handlers
- Use `React.memo` on components that re-render frequently

### Measuring in development

```bash
# Run Lighthouse in the terminal against localhost:3000
npx lighthouse http://localhost:3000 --only-categories=performance,accessibility --output=html --output-path=/tmp/lighthouse-report.html
open /tmp/lighthouse-report.html
```
