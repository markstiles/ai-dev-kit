# Functional Behavior Test Patterns

Reference library mapping common UI component behaviors to Playwright test scenarios. When generating functional tests, identify which patterns apply to the component and use the corresponding test templates.

## Behavior Detection

Read the Jira ticket and identify which of these patterns match. A component may match multiple patterns (e.g., a modal with a form inside).

| Keyword in Jira | Pattern |
|-----------------|---------|
| accordion, expand, collapse, toggle section | [Accordion](#accordion) |
| carousel, slider, slideshow, swipe | [Carousel](#carousel) |
| modal, dialog, popup, lightbox, overlay | [Modal / Dialog](#modal--dialog) |
| tab, tabbed, tab panel | [Tabs](#tabs) |
| dropdown, menu, mega-nav, flyout | [Dropdown Menu](#dropdown-menu) |
| form, input, submit, validate | [Form](#form) |
| tooltip, popover, hint | [Tooltip / Popover](#tooltip--popover) |
| video, player, embed | [Video Player](#video-player) |
| sticky, fixed header, scroll | [Sticky / Scroll Behavior](#sticky--scroll-behavior) |
| animation, transition, fade, slide-in | [Animation](#animation) |
| search, filter, sort | [Search / Filter](#search--filter) |
| pagination, load more, infinite scroll | [Pagination](#pagination) |
| notification, toast, alert, banner | [Notification / Toast](#notification--toast) |

---

## Accordion

### Tests to Generate

```typescript
test.describe('Accordion', () => {
  test('initially shows first item expanded (or all collapsed per spec)', async ({ page }) => {
    // Check initial state matches Jira requirements
  });

  test('clicking a trigger expands the content panel', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /section title/i });
    const panel = page.locator('[role="region"]').first();
    await trigger.click();
    await expect(panel).toBeVisible();
  });

  test('clicking an expanded trigger collapses its panel', async ({ page }) => {
    // Toggle test
  });

  test('only one panel open at a time (if single-expand mode)', async ({ page }) => {
    // Click second trigger, verify first panel closes
  });

  test('keyboard: Enter/Space toggles panel', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /section title/i });
    await trigger.focus();
    await page.keyboard.press('Enter');
    // Verify panel opens
    await page.keyboard.press('Space');
    // Verify panel closes
  });

  test('keyboard: Arrow keys move between triggers', async ({ page }) => {
    // ArrowDown moves to next trigger, ArrowUp to previous
  });

  test('ARIA: trigger has aria-expanded that updates', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /section title/i });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  test('ARIA: panel has aria-labelledby pointing to trigger', async ({ page }) => {
    // Verify relationship
  });
});
```

---

## Carousel

### Tests to Generate

```typescript
test.describe('Carousel', () => {
  test('displays the first slide initially', async ({ page }) => {
    // First slide visible, others hidden
  });

  test('next arrow advances to the next slide', async ({ page }) => {
    const nextBtn = page.getByRole('button', { name: /next/i });
    await nextBtn.click();
    // Verify second slide is now visible
  });

  test('previous arrow goes to the previous slide', async ({ page }) => {
    // Navigate forward then back
  });

  test('dot indicators show current position', async ({ page }) => {
    // Check active dot matches current slide
  });

  test('clicking a dot navigates to that slide', async ({ page }) => {
    // Click third dot, verify third slide
  });

  test('loops back to first slide after last (if enabled)', async ({ page }) => {
    // Navigate past last slide
  });

  test('auto-play pauses on hover (if auto-play enabled)', async ({ page }) => {
    // Hover over carousel, verify slide doesn't advance
  });

  test('keyboard: Arrow keys navigate slides', async ({ page }) => {
    const carousel = page.getByRole('region', { name: /carousel/i });
    await carousel.focus();
    await page.keyboard.press('ArrowRight');
    // Verify next slide
  });

  test('ARIA: slides have role="tabpanel" or aria-roledescription="slide"', async ({ page }) => {
    // Verify ARIA structure
  });

  test('ARIA: live region announces slide changes', async ({ page }) => {
    // Check aria-live="polite" on status
  });
});
```

---

## Modal / Dialog

### Tests to Generate

```typescript
test.describe('Modal', () => {
  test('opens when trigger is clicked', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /open/i });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
  });

  test('closes when close button is clicked', async ({ page }) => {
    // Open then close
  });

  test('closes when overlay/backdrop is clicked', async ({ page }) => {
    // Click outside the modal content
  });

  test('closes when Escape key is pressed', async ({ page }) => {
    // Open modal, press Escape
    await page.keyboard.press('Escape');
  });

  test('traps focus within the modal', async ({ page }) => {
    // Tab through all focusable elements, verify focus stays in modal
    // Tab past last element should wrap to first
  });

  test('returns focus to trigger element on close', async ({ page }) => {
    // Open, close, verify focus is back on trigger
  });

  test('prevents background scrolling when open', async ({ page }) => {
    // Check body has overflow: hidden or similar
  });

  test('ARIA: has role="dialog" and aria-modal="true"', async ({ page }) => {
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  test('ARIA: has aria-labelledby pointing to title', async ({ page }) => {
    // Verify label relationship
  });
});
```

---

## Tabs

### Tests to Generate

```typescript
test.describe('Tabs', () => {
  test('first tab is selected by default', async ({ page }) => {
    const firstTab = page.getByRole('tab').first();
    await expect(firstTab).toHaveAttribute('aria-selected', 'true');
  });

  test('clicking a tab shows its panel', async ({ page }) => {
    const secondTab = page.getByRole('tab').nth(1);
    await secondTab.click();
    // Verify corresponding panel is visible
  });

  test('clicking a tab hides other panels', async ({ page }) => {
    // Only one panel visible at a time
  });

  test('keyboard: Arrow keys move between tabs', async ({ page }) => {
    const firstTab = page.getByRole('tab').first();
    await firstTab.focus();
    await page.keyboard.press('ArrowRight');
    // Next tab is focused and activated
  });

  test('keyboard: Home/End moves to first/last tab', async ({ page }) => {
    // Home → first tab, End → last tab
  });

  test('ARIA: tablist, tab, and tabpanel roles present', async ({ page }) => {
    await expect(page.getByRole('tablist')).toBeVisible();
    const tabs = page.getByRole('tab');
    await expect(tabs).not.toHaveCount(0);
  });

  test('ARIA: tab has aria-controls pointing to panel', async ({ page }) => {
    // Verify relationship
  });

  test('ARIA: selected tab has aria-selected="true"', async ({ page }) => {
    // Verify state updates
  });
});
```

---

## Dropdown Menu

### Tests to Generate

```typescript
test.describe('Dropdown Menu', () => {
  test('menu is hidden initially', async ({ page }) => {
    const menu = page.getByRole('menu');
    await expect(menu).not.toBeVisible();
  });

  test('clicking trigger opens the menu', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /menu/i });
    await trigger.click();
    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('clicking outside closes the menu', async ({ page }) => {
    // Open then click body
  });

  test('Escape key closes the menu', async ({ page }) => {
    // Open then press Escape
  });

  test('keyboard: Arrow keys navigate menu items', async ({ page }) => {
    // ArrowDown moves to next item, ArrowUp to previous
  });

  test('keyboard: Enter selects the focused item', async ({ page }) => {
    // Focus item, press Enter
  });

  test('ARIA: trigger has aria-haspopup and aria-expanded', async ({ page }) => {
    // Verify attributes update
  });

  test('ARIA: menuitem role on each option', async ({ page }) => {
    // Verify roles
  });
});
```

---

## Form

### Tests to Generate

```typescript
test.describe('Form', () => {
  test('required fields show validation on empty submit', async ({ page }) => {
    const submit = page.getByRole('button', { name: /submit/i });
    await submit.click();
    // Check for validation messages
  });

  test('valid form submits successfully', async ({ page }) => {
    // Fill all required fields with valid data
    // Submit and verify success state
  });

  test('invalid email shows error message', async ({ page }) => {
    const email = page.getByLabel(/email/i);
    await email.fill('not-an-email');
    await email.blur();
    // Check for validation error
  });

  test('error messages are associated with fields via aria-describedby', async ({ page }) => {
    // Verify error message is linked to field
  });

  test('submit button shows loading state during submission', async ({ page }) => {
    // Verify loading indicator appears
  });

  test('keyboard: Tab moves between fields in order', async ({ page }) => {
    // Tab order follows visual order
  });
});
```

---

## Tooltip / Popover

### Tests to Generate

```typescript
test.describe('Tooltip', () => {
  test('shows on hover', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /info/i });
    await trigger.hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
  });

  test('shows on focus', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /info/i });
    await trigger.focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
  });

  test('hides when mouse leaves', async ({ page }) => {
    // Hover, move away, verify hidden
  });

  test('hides on Escape', async ({ page }) => {
    // Focus trigger, press Escape
  });

  test('ARIA: trigger has aria-describedby', async ({ page }) => {
    // Verify tooltip text is linked
  });
});
```

---

## Video Player

### Tests to Generate

```typescript
test.describe('Video Player', () => {
  test('shows poster image before play', async ({ page }) => {
    // Verify poster/thumbnail is visible
  });

  test('play button starts video', async ({ page }) => {
    const playBtn = page.getByRole('button', { name: /play/i });
    await playBtn.click();
    // Verify video is playing
  });

  test('pause button stops video', async ({ page }) => {
    // Play then pause
  });

  test('controls are keyboard accessible', async ({ page }) => {
    // Tab to controls, Enter activates
  });

  test('video has captions available (if required)', async ({ page }) => {
    // Check for track element or caption button
  });
});
```

---

## Sticky / Scroll Behavior

### Tests to Generate

```typescript
test.describe('Sticky Behavior', () => {
  test('element becomes sticky after scroll threshold', async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, 500));
    // Verify element has sticky positioning
  });

  test('element returns to normal after scrolling back up', async ({ page }) => {
    // Scroll down then back up
  });
});
```

---

## Animation

### Tests to Generate

```typescript
test.describe('Animation', () => {
  test('respects prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(TEST_URL);
    // Verify animations are disabled or reduced
  });

  test('animation triggers on scroll into view (if scroll-triggered)', async ({ page }) => {
    // Scroll element into viewport, verify animation class is applied
  });
});
```

---

## Search / Filter

### Tests to Generate

```typescript
test.describe('Search / Filter', () => {
  test('typing in search input filters results', async ({ page }) => {
    const input = page.getByRole('searchbox');
    await input.fill('test query');
    // Verify results update
  });

  test('clearing search restores all results', async ({ page }) => {
    // Fill then clear
  });

  test('filter controls update visible items', async ({ page }) => {
    // Select filter, verify list changes
  });

  test('no results state displays appropriately', async ({ page }) => {
    const input = page.getByRole('searchbox');
    await input.fill('xyznonexistentquery');
    // Verify empty state message
  });

  test('ARIA: search region has appropriate role', async ({ page }) => {
    await expect(page.getByRole('search')).toBeVisible();
  });

  test('ARIA: live region announces result count changes', async ({ page }) => {
    // Check aria-live updates
  });
});
```

---

## Pagination

### Tests to Generate

```typescript
test.describe('Pagination', () => {
  test('displays correct page of results', async ({ page }) => {
    // Verify first page content
  });

  test('next button loads next page', async ({ page }) => {
    const next = page.getByRole('link', { name: /next/i });
    await next.click();
    // Verify page 2 content
  });

  test('previous button loads previous page', async ({ page }) => {
    // Navigate forward then back
  });

  test('ARIA: current page is indicated with aria-current="page"', async ({ page }) => {
    // Verify active page indicator
  });

  test('ARIA: pagination has role="navigation" with label', async ({ page }) => {
    await expect(page.getByRole('navigation', { name: /pagination/i })).toBeVisible();
  });
});
```

---

## Notification / Toast

### Tests to Generate

```typescript
test.describe('Notification / Toast', () => {
  test('appears when triggered', async ({ page }) => {
    // Trigger notification, verify visible
  });

  test('auto-dismisses after timeout (if configured)', async ({ page }) => {
    // Wait for auto-dismiss
  });

  test('can be manually dismissed', async ({ page }) => {
    const close = page.getByRole('button', { name: /close|dismiss/i });
    await close.click();
    // Verify hidden
  });

  test('ARIA: has role="alert" or role="status"', async ({ page }) => {
    // Verify role for screen reader announcement
  });

  test('ARIA: uses aria-live for dynamic content', async ({ page }) => {
    // Verify live region
  });
});
```

---

## Static Component (No Behaviors)

If the component has no interactive behaviors:
- Skip functional testing entirely
- Note "Static component — no functional requirements" in the report
- Still run visual, accessibility, and Lighthouse tests
