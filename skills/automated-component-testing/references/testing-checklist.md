# Testing Checklist & Pass/Fail Criteria

Quick reference for interpreting test results across all 4 phases.

## Visual Testing Thresholds

| Similarity % | Verdict | Action |
|--------------|---------|--------|
| ≥ 95% | **PASS** | No action needed |
| 85–94% | **WARN** | Review diff images — likely font rendering or anti-aliasing differences |
| < 85% | **FAIL** | Significant layout/styling deviation — developer must address |

### Known False Positives
- **Font rendering**: Browser fonts render differently than Figma. Sub-pixel differences are expected.
- **Anti-aliasing**: Border-radius and shadow edges will differ slightly between Figma and browser.
- **Image compression**: JPEG artifacts may differ between source and rendered version.
- **Scrollbar visibility**: macOS may show/hide scrollbars affecting layout.
- **Sub-pixel rounding**: CSS `calc()` values round differently than Figma's vector renderer.

### What Indicates a Real Problem
- Incorrect spacing/padding (visible gaps or overlaps)
- Wrong colors or missing color scheme application
- Missing elements or wrong content order
- Misaligned grid/flex layout
- Responsive breakpoint not triggering at expected width
- Wrong typography scale (noticeably different heading or body sizes)

## Functional Testing Criteria

| Result | Verdict | Action |
|--------|---------|--------|
| All tests pass | **PASS** | No action needed |
| Any test fails | **FAIL** | Fix the failing behavior |
| No functional requirements | **SKIP** | Note as static component in report |

### Required Checks (When Applicable)
- [ ] All interactive elements respond to both mouse and keyboard
- [ ] State transitions are correct (open/close, active/inactive)
- [ ] ARIA attributes update with state changes
- [ ] Focus management is correct (trap for modals, return for popups)
- [ ] Animations respect `prefers-reduced-motion`

## Accessibility Criteria (WCAG 2.2 AA)

| Finding | Verdict | Action |
|---------|---------|--------|
| 0 critical + 0 serious violations | **PASS** | No action needed |
| Any critical violation | **FAIL** | Must fix before shipping |
| Any serious violation | **FAIL** | Must fix before shipping |
| Moderate violations only | **WARN** | Fix recommended, not blocking |
| Minor violations only | **WARN** | Document and track |

### Mandatory Checks
- [ ] Color contrast: 4.5:1 for normal text, 3:1 for large text (18px+ or 14px+ bold)
- [ ] All images have appropriate `alt` text
- [ ] All form inputs have associated labels
- [ ] Focus indicators are visible on all interactive elements
- [ ] Tab order follows logical reading order
- [ ] No keyboard traps (user can always navigate away)
- [ ] Heading hierarchy doesn't skip levels within component
- [ ] Touch targets are at least 24x24px (WCAG 2.2 Target Size)

### Keyboard Navigation Test Matrix

| Element Type | Expected Keys | Check |
|-------------|---------------|-------|
| Button | Enter, Space | Activates |
| Link | Enter | Navigates |
| Checkbox | Space | Toggles |
| Radio | Arrow keys | Moves selection |
| Tab panel | Arrow keys | Switches tab |
| Menu | Arrow keys, Enter, Escape | Navigate, select, close |
| Modal | Tab (trapped), Escape | Focus stays in modal, Escape closes |
| Accordion | Enter, Space | Toggle section |
| Combobox | Arrow keys, Enter, Escape | Navigate, select, close |

## Lighthouse Thresholds

| Category | Minimum Score | Verdict |
|----------|--------------|---------|
| Performance | 90 | PASS if ≥ 90, FAIL if < 90 |
| Accessibility | 90 | PASS if ≥ 90, FAIL if < 90 |
| Best Practices | 90 | PASS if ≥ 90, FAIL if < 90 |
| SEO | 90 | PASS if ≥ 90, FAIL if < 90 |

### Common Lighthouse Fixes

| Audit | Fix |
|-------|-----|
| Largest Contentful Paint > 2.5s | Optimize hero image (WebP, proper sizing, preload) |
| Cumulative Layout Shift > 0.1 | Add explicit width/height to images, reserve space for dynamic content |
| First Input Delay > 100ms | Reduce JavaScript bundle, defer non-critical scripts |
| Missing alt text | Add `alt` attribute to all `<img>` elements |
| Low contrast | Adjust colors to meet WCAG AA ratios |
| Missing meta description | Add `<meta name="description">` (usually page-level, not component issue) |

## VXA Best Practices Checklist

| Practice | Check |
|----------|-------|
| Container queries | Uses `@container` on parent, `@container-type` queries for responsive |
| Typography | Uses project typography classes from `typography.instructions.md`, not generic `text-xl`, `text-4xl` |
| Container widths | Uses `max-w-480`, `max-w-300`, not arbitrary `max-w-[800px]` |
| Border radius | Uses `rounded-default`, not `rounded-lg`, `rounded-xl` |
| Color schemes | Uses CVA `getColorClassNamesCva()` for theme variants |
| Design tokens | Uses `var(--vxa-*)` CSS variables for design system values |
| TypeScript | No `any` types, proper interface definitions |
| Inline styles | Avoided except for values without Tailwind equivalents (gradients, clip-path) |
| Content SDK | Uses `@sitecore-content-sdk/nextjs`, never `@sitecore-jss/*` |

## Overall Verdict

| Condition | Overall |
|-----------|---------|
| All phases PASS | **PASS** |
| Any phase WARN, none FAIL | **NEEDS ATTENTION** |
| Any phase FAIL | **FAIL** |
