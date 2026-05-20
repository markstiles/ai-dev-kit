# Accessibility Guidelines

Reference for WCAG 2.1/2.2 standards, semantic patterns, and testing. Load this instruction file when building or auditing components for accessibility compliance.

For VXA-specific accessibility patterns (ARIA widgets, keyboard event handlers, focus management, skip links, image alt text conventions), see `design/accessibility-performance.md`.

## WCAG Principles

- **Perceivable**: Text alternatives, adaptable layouts, captions/transcripts, clear visual separation
- **Operable**: Keyboard access to all features, sufficient time, seizure-safe content, efficient navigation and location, alternatives for complex gestures
- **Understandable**: Readable content, predictable interactions, clear help and recoverable errors
- **Robust**: Proper role/name/value for controls; reliable with assistive tech and varied user agents

## WCAG 2.2 Highlights

- Focus indicators are clearly visible and not hidden by sticky UI
- Dragging actions have keyboard or simple pointer alternatives
- Interactive targets meet minimum sizing to reduce precision demands
- Help is consistently available where users typically need it
- Avoid asking users to re-enter information you already have
- Authentication avoids memory-based puzzles and excessive cognitive load

## Semantic HTML

- Native elements first; add ARIA only when a native equivalent does not exist
- Use landmarks: `<main>`, `<nav>`, `<header>`, `<footer>`, `<aside>`
- Maintain sequential heading hierarchy — no skipping levels (`h1` → `h2` → `h3`)
- Use `<button>` for actions, `<a>` for navigation — never `<div onClick>`
- Structure lists and tables with appropriate semantics and header associations

## Forms

- Label every control; expose a programmatic name that matches the visible label
- Provide instructions and examples before input
- Validate clearly; retain user input; describe errors inline and in a summary when complex
- Use `autocomplete` and identify input purpose where supported

## Media and Motion

- Provide captions for prerecorded and live content and transcripts for audio
- Offer audio description where visuals are essential to understanding
- Avoid autoplay; if used, provide immediate pause/stop/mute
- Honor `prefers-reduced-motion`; provide non-motion alternatives

## Images and Graphics

- Write purposeful `alt` text; mark decorative images with `alt=""`
- Provide long descriptions for complex visuals (charts/diagrams) via adjacent text or links
- Ensure essential graphical indicators meet contrast requirements

## Color and Contrast

- Normal text (< 18px regular or < 14px bold): **4.5:1 minimum**
- Large text (≥ 18px regular or ≥ 14px bold): **3:1 minimum**
- UI components and graphical objects: **3:1 minimum**
- Do not rely on color alone to communicate status or meaning

## Keyboard and Focus

- All functionality works with keyboard alone
- Provide visible focus indicators — never remove outlines without an accessible alternative
- Manage focus for dialogs, menus, and route changes; restore focus to the trigger
- Provide alternatives to drag-and-drop and complex gestures
- Avoid precision requirements; meet minimum target sizes

## Dynamic Interfaces

- Announce important updates with `aria-live` regions at appropriate politeness levels
- Custom widgets must expose correct role, name, state and be fully keyboard-operable
- Manage focus on view/route changes in SPAs

## Responsive and Zoom

- Support up to 400% zoom without two-dimensional scrolling for reading flows
- Avoid images of text; allow reflow and text spacing adjustments without loss

## Checklists

### Developer Checklist

- [ ] Use semantic HTML elements; prefer native controls
- [ ] Label every input; describe errors inline
- [ ] Manage focus on modals, menus, dynamic updates, and route changes
- [ ] Provide keyboard alternatives for pointer/gesture interactions
- [ ] Respect `prefers-reduced-motion`; avoid autoplay or provide controls
- [ ] Support text spacing, reflow, and minimum target sizes

### QA Checklist

- [ ] Keyboard-only run-through; verify visible focus and logical order
- [ ] Screen reader smoke test on critical paths
- [ ] Test at 400% zoom and with high-contrast/forced-colors modes
- [ ] Run automated checks (axe/pa11y/Lighthouse) and confirm no blockers

## Testing Commands

```bash
# Axe CLI
npx @axe-core/cli http://localhost:3000 --exit

# pa11y with HTML report
npx pa11y http://localhost:3000 --reporter html > a11y-report.html

# Lighthouse accessibility audit
npx lhci autorun --only-categories=accessibility
```

## Anti-Patterns

- Removing focus outlines without providing an accessible alternative
- Building custom widgets when native elements suffice
- Using ARIA where semantic HTML would be better
- Relying on hover-only or color-only cues for critical info
- Autoplaying media without immediate user control
- Using `transition-all` without a `prefers-reduced-motion` guard
