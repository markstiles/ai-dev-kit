---
name: "xmc-search-analytics"
description: "Implement Sitecore Cloud SDK search and navigation analytics for XM Cloud projects. Analyzes existing search components, identifies trackable interactions, and walks through implementing page view events, entity view events, widget view/click/facet/navigation/suggestion events, and GTM dataLayer integration. Use when adding or auditing search analytics in a Sitecore XM Cloud + Next.js solution."
---

# XM Cloud Search Analytics

## Overview

This skill provides a structured workflow for implementing and auditing Sitecore Cloud SDK search analytics in an XM Cloud + Next.js project. It covers the full lifecycle: SDK initialization, page-level events, search widget events, and GTM dataLayer integration.

Search analytics in Sitecore XM Cloud span two systems:

1. **Sitecore Cloud SDK events** — sent to Sitecore Personalize/CDP and Sitecore Search for behavioral intelligence (page views, entity views, widget interactions).
2. **GTM dataLayer events** — pushed to `window.dataLayer` for Google Tag Manager consumption (search submissions, results views, result clicks, interactions).

Both systems serve different purposes and are often implemented together.

## Prerequisites

- Sitecore XM Cloud project with Next.js rendering host
- `@sitecore-cloudsdk/core`, `@sitecore-cloudsdk/events`, and `@sitecore-cloudsdk/search` packages installed
- `@sitecore-jss/sitecore-jss-nextjs` installed
- Environment variables configured:
  - `NEXT_PUBLIC_SITECORE_EDGE_URL` (or equivalent in `temp/config`)
  - `NEXT_PUBLIC_SITECORE_EDGE_CONTEXT_ID`
  - `NEXT_PUBLIC_SITECORE_SEARCH_WIDGET_ID` — widget ID from Sitecore Search admin
  - `NEXT_PUBLIC_SITECORE_SEARCH_SUGGEST_WIDGET_ID` — (optional) separate widget for suggestion queries
  - `NEXT_PUBLIC_SITECORE_SEARCH_PAGE_SOURCE_ID` — search source ID(s)
  - `NEXT_PUBLIC_PERSONALIZE_SCOPE` — personalization scope

## Required Workflow

**Follow these steps in order. Do not skip steps.**

### Step 1: Audit the Existing System

Before implementing anything, analyze the codebase to understand what exists.

#### 1a. Check SDK Initialization

Search for `CloudSDK` imports and initialization:

```
grep: CloudSDK
grep: @sitecore-cloudsdk/core
grep: addSearch().addEvents().initialize()
```

**What to verify:**

- SDK is initialized once, early in the app lifecycle (typically in a `Bootstrap` component rendered from `_app.tsx`)
- `.addSearch()` is chained before `.initialize()` — required for any search widget events
- `.addEvents()` is chained before `.initialize()` — required for `pageView()` and `event()` calls
- `enableBrowserCookie: true` is set for cross-session tracking
- `cookieDomain` is set to the top-level domain (e.g., `.example.com`, not `www.example.com`)

**Reference initialization pattern:**

```tsx
// Bootstrap.tsx — rendered in _app.tsx
import { CloudSDK } from '@sitecore-cloudsdk/core/browser';
import '@sitecore-cloudsdk/events/browser';
import '@sitecore-cloudsdk/search/browser';

useEffect(() => {
  CloudSDK({
    sitecoreEdgeUrl: config.sitecoreEdgeUrl,
    sitecoreEdgeContextId: config.sitecoreEdgeContextId,
    siteName: site.name,
    enableBrowserCookie: true,
    cookieDomain: window.location.hostname.replace(/^www\./, ''),
  })
    .addSearch()
    .addEvents()
    .initialize();
}, [site.name]);
```

> **Important:** Both `addSearch()` and `addEvents()` must be called even if you only want one category of events. The SDK requires both to be present before `initialize()`. Search widget data requests (`getWidgetData`) also depend on `addSearch()`.

#### 1b. Identify Search Components

Search the codebase for components that handle search interactions:

```
grep: SearchBase|SearchHeader|SearchFacets|SearchTabs|QuickSearch|LocationsSearch
grep: getWidgetData
grep: search.service|search.sdk
```

Build a map of:

| Component | Role | Potential Events |
|---|---|---|
| Search results page | Displays paginated results | Widget view, results view (GTM) |
| Search input/header | Text input + submit | Search submit (GTM), search interaction (GTM) |
| Search tabs/categories | Tab filtering | Facet click (widget), results view (GTM) |
| Search facets/filters | Checkbox/radio filters | Facet click (widget), results view (GTM) |
| Search result cards | Clickable result items | Item click (widget), results click (GTM) |
| Pagination | Page navigation | Navigation click (widget), results view (GTM) |
| Quick search/autocomplete | Suggestion dropdown | Suggestion click (widget), search interaction (GTM) |
| Locations search | Map/list location results | Results view (GTM), results click (GTM) |

#### 1c. Identify Page-Level Event Components

Search for existing page view and entity view tracking:

```
grep: pageView|entityView
grep: CdpPageView
```

**What to verify:**

- `pageView()` fires on each client-side navigation in normal mode
- `entityView()` fires alongside pageView for search content indexing
- Both are disabled in editing/preview modes and optionally in development

#### 1d. Check for Existing Analytics Module

Search for a centralized analytics utility:

```
grep: search-analytics|trackWidget|trackSearch
```

Document which events are already implemented and which components consume them.

### Step 2: Present Findings and Confirm Scope

Present the audit findings to the user. Use this template:

---

**Search Analytics Audit Results**

**SDK Initialization:** ✅/❌ (location: `path/to/Bootstrap.tsx`)

**Page-Level Events:**
- [ ] `pageView()` — tracks page navigation to CDP
- [ ] `entityView()` — tracks content entity views to Search

**Cloud SDK Widget Events (sent to Sitecore Search):**
- [ ] `widgetView` — fired when search results render
- [ ] `widgetItemClick` — fired when a user clicks a search result
- [ ] `widgetFacetClick` — fired when a user selects a facet/filter or tab
- [ ] `widgetNavigationClick` — fired when a user paginates
- [ ] `widgetSuggestionClick` — fired when a user clicks an autocomplete suggestion

**GTM DataLayer Events (sent to `window.dataLayer`):**
- [ ] `search_submit` — fired when user submits a search query
- [ ] `search_results_view` — fired when results render (includes filter/tab/page context)
- [ ] `search_results_click` — fired when user clicks a result item
- [ ] `search_interaction` — fired on search input interactions (submit, suggestion click, quick link click)

**Components identified:** (list)
**Events not yet implemented:** (list)

---

Ask the user: **"Which events would you like to implement? I can implement all missing events, or we can focus on a specific subset."**

### Step 3: Implement SDK Initialization (if missing)

If the SDK is not initialized, create the Bootstrap component:

**File:** `src/Bootstrap.tsx`

```tsx
import { useEffect } from 'react';
import { CloudSDK } from '@sitecore-cloudsdk/core/browser';
import '@sitecore-cloudsdk/events/browser';
import '@sitecore-cloudsdk/search/browser';
import config from 'temp/config';
import { LayoutServicePageState } from '@sitecore-jss/sitecore-jss-nextjs';

const Bootstrap = (props): JSX.Element | null => {
  useEffect(() => {
    const pageState = props.layoutData?.sitecore?.context.pageState;
    CloudSDK({
      sitecoreEdgeUrl: config.sitecoreEdgeUrl,
      sitecoreEdgeContextId: config.sitecoreEdgeContextId,
      siteName: props.site?.name || config.sitecoreSiteName,
      enableBrowserCookie: true,
      cookieDomain: window.location.hostname.replace(/^www\./, ''),
    })
      .addSearch()
      .addEvents()
      .initialize();
  }, [props.site?.name]);

  return null;
};

export default Bootstrap;
```

Then render it in `_app.tsx`:

```tsx
<Bootstrap {...pageProps} />
```

### Step 4: Implement Page-Level Events (if missing)

#### 4a. Page View + Entity View Component

**File:** `src/components/Feature/SXA/CdpPageView.tsx`

The `CdpPageView` component fires both `pageView()` (CDP) and `entityView()` (Search) on every client-side page navigation.

```tsx
import { CdpHelper, LayoutServicePageState, useSitecoreContext } from '@sitecore-jss/sitecore-jss-nextjs';
import { useEffect } from 'react';
import { pageView } from '@sitecore-cloudsdk/events/browser';
import { entityView } from '@sitecore-cloudsdk/search/browser';
import config from 'temp/config';

const CdpPageView = (): JSX.Element => {
  const {
    sitecoreContext: { pageState, route, variantId, site },
  } = useSitecoreContext();

  useEffect(() => {
    if (pageState !== LayoutServicePageState.Normal || !route?.itemId) return;
    if (process.env.NODE_ENV === 'development') return;

    const language = route.itemLanguage || config.defaultLanguage;
    const scope = process.env.NEXT_PUBLIC_PERSONALIZE_SCOPE;
    const pageVariantId = CdpHelper.getPageVariantId(route.itemId, language, variantId as string, scope);

    pageView({
      language,
      page: route.name,
      channel: 'WEB',
      currency: 'USD',
      pageVariantId,
    }).catch((e) => console.debug(e));

    entityView({
      entity: { id: route.itemId, entity: 'content', uri: window.location.pathname },
      page: route.name,
      language,
      currency: 'USD',
      channel: 'WEB',
      pathname: window.location.pathname,
    }).catch((e) => console.debug(e));
  }, [pageState, route, variantId, site]);

  return <></>;
};

export default CdpPageView;
```

**Mount in Layout's Scripts component:**

```tsx
<CdpPageView />
```

#### Event Details

| Event | SDK Function | Package | Purpose |
|---|---|---|---|
| **pageView** | `pageView()` | `@sitecore-cloudsdk/events/browser` | Tracks page navigation for Sitecore Personalize/CDP. Requires `pageVariantId` for personalization variant attribution. |
| **entityView** | `entityView()` | `@sitecore-cloudsdk/search/browser` | Tracks content views for Sitecore Search behavioral analytics. Links the page URI to a content entity ID. |

> **Docs:** [Entity View Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/entity-view-events.html) · [View Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/view-events.html)

### Step 5: Implement the Search Analytics Module

Create a centralized analytics utility that wraps both Cloud SDK calls and GTM dataLayer pushes.

**File:** `src/lib/search-analytics.ts`

This module exports two categories of functions:

#### 5a. GTM DataLayer Events

These push structured objects to `window.dataLayer` for GTM/GA4 consumption.

**Pattern:**

```tsx
export const trackSomeEvent = (payload: SomePayload): void => {
  if (typeof window === 'undefined') return;
  const normalizedPayload = { event: 'event_name', ...payload };
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(normalizedPayload);
};
```

**Events to implement:**

| Function | Event Name | When to Fire | Key Payload Fields |
|---|---|---|---|
| `trackSearchSubmitEvent` | `search_submit` | User presses Enter or clicks submit in search input | `search_type`, `search_term`, `suggested_search`, `active_tab`, `active_filters` |
| `trackSearchResultsViewEvent` | `search_results_view` | New results render (tab change, filter change, pagination, new query) | `search_term`, `active_tab`, `active_filters`, `page_number`, `filter_clicked`, `location_search`, `filter_action`, `tab_clicked` |
| `trackSearchResultsClickEvent` | `search_results_click` | User clicks a search result link | `search_term`, `suggested_search`, `active_tab`, `active_filters`, `location_search`, `content_type`, `result_position` |
| `trackSearchInteraction` | `search_interaction` | Any search input interaction (submit, suggestion click, quick link click) | `searchAction`, `searchSource`, `searchKeyword`, `searchLabel`, `searchDestination` |

#### 5b. Cloud SDK Widget Events

These call `@sitecore-cloudsdk/search/browser` functions to send behavioral data to Sitecore Search.

**Common parameters:**

- `widgetId` — defaults to `process.env.NEXT_PUBLIC_SITECORE_SEARCH_WIDGET_ID` or `'search_results_widget'`
- `pathname` — always `window.location.pathname`
- `request.keyword` — the current search query (when applicable)

| Function | SDK Call | When to Fire | Key Parameters |
|---|---|---|---|
| `trackWidgetView` | `widgetView()` | Search results render on the page | `request.keyword`, `entities[]` (array of `{ id, entity: 'content' }`), `widgetId`, `pathname` |
| `trackWidgetItemClick` | `widgetItemClick()` | User clicks a search result | `request.keyword`, `entity` (`{ id, entity: 'content' }`), `itemPosition`, `widgetId`, `pathname` |
| `trackWidgetFacetClick` | `widgetFacetClick()` | User selects a facet checkbox, filter, or search tab | `request.keyword`, `filters[]` (array with facet metadata), `widgetId`, `pathname` |
| `trackWidgetNavigationClick` | `widgetNavigationClick()` | User clicks a pagination control | `itemPosition`, `widgetId`, `pathname` |
| `trackWidgetSuggestionClick` | `widgetSuggestionClick()` | User clicks an autocomplete suggestion | `request.keyword`, `filters[]` (suggestion metadata), `widgetId`, `pathname` |

> **Docs:**
> - [Widget View Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/widget-view-events.html)
> - [Widget Item Click Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/widget-item-click-events.html)
> - [Facet Click Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/facet-click-events.html)
> - [Navigation Click Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/navigation-click-events.html)
> - [Suggestion Click Events](https://doc.sitecore.com/sdk/en/developers/005/cloud-sdk/suggestion-click-events.html)

**Implementation pattern for widget events:**

```tsx
import { widgetItemClick } from '@sitecore-cloudsdk/search/browser';

export const trackWidgetItemClick = async (payload: WidgetItemClickPayload): Promise<void> => {
  if (typeof window === 'undefined') return;
  try {
    await widgetItemClick({
      request: { keyword: payload.keyword },
      entity: { id: payload.itemId, entity: 'content' },
      itemPosition: payload.itemPosition,
      widgetId: payload.widgetId || SEARCH_WIDGET_ID,
      pathname: window.location.pathname,
    });
  } catch (error) {
    console.warn('[search-analytics] Failed to track widget item click:', error);
  }
};
```

> **Key rule:** All widget event calls should be wrapped in try/catch. The SDK may throw if initialization hasn't completed or if the event is rejected. Use `console.warn` for failures — never let analytics break the user experience.

### Step 6: Wire Events into Components

This is where the complexity lies. Each search interaction must fire the correct combination of events.

#### 6a. Search Results Page (`SearchBase` or equivalent)

**On results render** (in a `useEffect` watching `resultsData`):

```tsx
// GTM: track results view with filter/tab/page context
trackSearchResultsViewEvent({
  search_term: query,
  active_tab: activeTab,
  active_filters: buildActiveFiltersString(facets),
  page_number: page,
  filter_clicked: determineFilterClicked(prevFacets, facets),
  location_search: false,
  filter_action: determineFilterAction(prevFacets, facets),
  tab_clicked: prevTab !== activeTab ? activeTab : 'undefined',
});

// Cloud SDK: track widget view with result entity IDs
trackWidgetView({
  keyword: query,
  resultIds: resultsData.items.map((item) => item.id),
});
```

> **Important pattern:** Use a `useRef` to track previous state (query, tab, facets, page) so you can determine *what changed* and report it accurately in `filter_clicked`, `filter_action`, and `tab_clicked` fields.

**On result click** (in click handler):

```tsx
// GTM
trackSearchResultsClickEvent({
  search_term: query,
  suggested_search: false,
  active_tab: activeTab,
  active_filters: buildActiveFiltersString(facets),
  location_search: false,
  content_type: item.contentType,
  result_position: index,
});

// Cloud SDK
trackWidgetItemClick({
  itemId: item.id,
  itemPosition: index,
  keyword: query,
});
```

**On search submit** (form submit handler):

```tsx
trackSearchSubmitEvent({
  search_type: 'hero', // or 'header' or 'location'
  search_term: searchTerm,
  suggested_search: false,
  active_tab: activeTab,
  active_filters: buildActiveFiltersString(facets),
});
```

#### 6b. Search Input/Header (`SearchHeader`)

**On form submit:**

```tsx
trackSearchInteraction({
  searchAction: 'submit',
  searchSource: 'search-header',
  searchKeyword: inputValue,
});
```

#### 6c. Search Tabs (`SearchTabs`)

**On tab click:**

```tsx
const handleTabClick = (tab: string) => {
  trackWidgetFacetClick({
    keyword: currentQuery, // Request keyword is mandatory for correct tracking!
    facetName: 'category',
    facetTitle: tabLabel,
    facetValue: tab,
    facetPosition: 0,
    valuePosition: tabIndex,
  });
  onTabChange(tab);
};
```

> **Note:** Tabs are tracked as facet clicks because Sitecore Search treats category filtering as a facet interaction. The `facetName` should be `'category'` to align with the Search content type facet.

#### 6d. Search Facets/Filters (`SearchFacets`)

**On checkbox toggle:**

```tsx
onChange={() => {
  onToggle(option.value);
  trackWidgetFacetClick({
    keyword: currentQuery, // Request keyword is mandatory for correct tracking!
    facetName: title,
    facetTitle: title,
    facetValue: option.value,
    facetPosition: 0,
    valuePosition: options.indexOf(option),
  });
}}
```

#### 6e. Pagination

**On page change:**

```tsx
trackWidgetNavigationClick({
  itemPosition: newPage,
});
```

#### 6f. Quick Search / Autocomplete (`QuickSearch`)

**On suggestion click:**

```tsx
trackWidgetSuggestionClick({
  keyword: currentQuery, // Request keyword is mandatory for correct tracking!
  suggestionText: suggestion.text,
  suggestionPosition: index,
  widgetId: SUGGEST_WIDGET_ID,
});

trackSearchInteraction({
  searchAction: 'suggestion_click',
  searchSource: 'quick-search',
  searchKeyword: currentQuery,
  searchLabel: suggestion.text,
  searchDestination: `/search?q=${encodeURIComponent(suggestion.text)}`,
});
```

**On quick link click:**

```tsx
trackSearchInteraction({
  searchAction: 'quick_link_click',
  searchSource: 'quick-search',
  searchLabel: link.text,
  searchDestination: link.url,
});
```

**On submit from quick search:**

```tsx
trackSearchSubmitEvent({
  search_type: 'header',
  search_term: query,
  suggested_search: false,
});

trackSearchInteraction({
  searchAction: 'submit',
  searchSource: 'quick-search',
  searchKeyword: query,
});
```

#### 6g. Location Search

Location search follows the same patterns as general search but with `location_search: true` in GTM events and appropriate `search_type: 'location'` for submit events.

### Step 7: Implement Browser ID Resolution

Search widget data requests require a `userId` in the `Context` object. Resolve this from the Cloud SDK's browser ID:

```tsx
import { getBrowserId } from '@sitecore-cloudsdk/core/browser';

export const resolveBrowserId = async (): Promise<string> => {
  try {
    const id = await getBrowserId();
    if (typeof id === 'string' && id.trim().length > 0) return id;
  } catch {
    // ignore and fallback
  }
  // Fallback: generate a session-scoped ID
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  return `guest_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
};
```

This browser ID is used when creating the `Context` for `getWidgetData()` calls:

```tsx
import { Context } from '@sitecore-cloudsdk/search/browser';

const userId = await resolveBrowserId();
const context = new Context({
  locale: { language: 'en', country: 'us' },
  user: { userId },
});

const response = await getWidgetData(new WidgetRequestData([widgetRequest]), context);
```

### Step 8: Validate Implementation

After wiring all events, verify the implementation:

1. **Console verification** — check `console.log` / `console.debug` output for each event type
2. **Network tab** — confirm outbound requests to Sitecore Edge/Search endpoints
3. **GTM Debug Mode** — verify `dataLayer.push()` events appear in Tag Assistant
4. **Sitecore Search Analytics dashboard** — confirm widget events appear within 24 hours

**Validation checklist:**

- [ ] SDK initializes without errors on page load
- [ ] `pageView` fires on client-side navigation (not in edit/preview mode)
- [ ] `entityView` fires alongside pageView
- [ ] `widgetView` fires when search results render
- [ ] `widgetItemClick` fires when clicking a result
- [ ] `widgetFacetClick` fires when selecting a filter or switching tabs
- [ ] `widgetNavigationClick` fires when paginating
- [ ] `widgetSuggestionClick` fires when clicking an autocomplete suggestion
- [ ] GTM `search_submit` fires on form submission
- [ ] GTM `search_results_view` fires on results render with correct metadata
- [ ] GTM `search_results_click` fires on result click with correct position
- [ ] GTM `search_interaction` fires on input interactions
- [ ] No analytics errors break the user experience (all wrapped in try/catch)

## Implementation Rules

### Error Handling

- **Never let analytics break the UI.** All Cloud SDK calls must be wrapped in try/catch.
- Use `console.warn` for failed analytics calls, not `console.error`.
- Use `console.debug` for successful tracking in development.

### SSR Safety

- **All analytics functions must guard against server-side execution.** Check `typeof window === 'undefined'` at the top of every function.
- Cloud SDK functions are browser-only — they must only be called in `useEffect`, event handlers, or other client-side code.

### Widget ID Management & Event Alignment

Different widget types track analytics differently and use separate event configurations. Managing them reliably across the application is critical. 

**Best Practice: Centralized Constants**
Instead of falling back to default strings inline everywhere, consolidate Widget IDs into a central file (e.g., `src/lib/search-constants.ts`):
```typescript
export const SEARCH_WIDGET_ID = process.env.NEXT_PUBLIC_SITECORE_SEARCH_WIDGET_ID || 'rfkid_7';
export const SUGGEST_WIDGET_ID = process.env.NEXT_PUBLIC_SITECORE_SEARCH_SUGGEST_WIDGET_ID || 'rfkid_6';
```

**Known Default Widget Types, IDs, and Intended Pages:**

| Widget Name | Widget ID / RFK ID | Page Type | Widget Type |
|---|---|---|---|
| Search Results | `rfkid_7` | Search results page | Search Results |
| Preview Search | `rfkid_6` | Global (Header/Autocomplete) | Preview Search |
| You May Also Like | `rfkid_32` | Content page | Recommendation |
| May We Suggest | `rfkid_31` | Content page | Recommendation |
| Recently Viewed | `rfkid_3` | Home page | Recommendation |
| Trending Content | `rfkid_2` | Home page | Recommendation |
| Personalized For You | `rfkid_1` | Home page | Recommendation |
| May We Suggest (404) | `rfkid_51` | Not found page | Recommendation |
| May We Suggest (404) | `rfkid_41` | Not found page | Recommendation |

> **Crucial Rule:** For both Preview Search (`rfkid_6`) and Full Page Search (`rfkid_7`), the `request` object (containing the keyword) is **required** in the event payload to correctly capture keyword click-related analytics. Always ensure `request: { keyword: currentQuery }` is included in their payloads.

**Official Sitecore Search Event Documentation:**
- [Recommendation widget events](https://doc.sitecore.com/search/en/developers/search-js-sdk-for-react/recommendation-widget-events.html)
- [Preview Search widget events](https://doc.sitecore.com/search/en/developers/search-js-sdk-for-react/preview-search-widget-events.html)
- [Search results widget events](https://doc.sitecore.com/search/en/developers/search-js-sdk-for-react/search-results-widget-events.html)
- [Global events](https://doc.sitecore.com/search/en/developers/search-js-sdk-for-react/global-events.html)
- [Funnel events](https://doc.sitecore.com/search/en/developers/search-js-sdk-for-react/funnel-events.html)

### Event Timing

- **Widget view events** should fire when results *finish rendering*, not when the search request is sent. Use a `useEffect` on the results data state.
- **Results view GTM events** should also fire on render, not on request. This ensures the user actually saw the results.
- **Click events** fire immediately in the click handler — do not await them before navigating.

### Dual-Event Pattern

Many interactions require firing both a Cloud SDK widget event AND a GTM dataLayer event:

| Interaction | Cloud SDK Event | GTM Event |
|---|---|---|
| Results render | `widgetView` | `search_results_view` |
| Result click | `widgetItemClick` | `search_results_click` |
| Tab/facet change | `widgetFacetClick` | (captured in next `search_results_view`) |
| Pagination | `widgetNavigationClick` | (captured in next `search_results_view`) |
| Suggestion click | `widgetSuggestionClick` | `search_interaction` |
| Search submit | — | `search_submit` + `search_interaction` |

### State Tracking for Accurate Metadata

Use `useRef` to track previous search state so that `search_results_view` events can report what changed:

```tsx
const prevSearchStateRef = useRef({ query, activeTab, facets, page });

useEffect(() => {
  if (!resultsData) return;

  const prev = prevSearchStateRef.current;
  const filterClicked = determineWhatChanged(prev.facets, facets);
  const filterAction = prev.facets !== facets ? 'add' | 'remove' : 'undefined';
  const tabClicked = prev.activeTab !== activeTab ? activeTab : 'undefined';

  trackSearchResultsViewEvent({ /* ... */ });

  prevSearchStateRef.current = { query, activeTab, facets, page };
}, [resultsData]);
```

## Sitecore Cloud SDK Event Reference

### Entity View Event

Tracks a content entity being viewed. Used for behavioral ranking in Sitecore Search.

```tsx
entityView({
  entity: { id: itemId, entity: 'content', uri: pathname },
  page: pageName,
  language: 'en',
  currency: 'USD',
  channel: 'WEB',
  pathname: pathname,
});
```

**Required fields:** `entity.id`, `entity.entity`, `page`, `language`, `currency`, `channel`, `pathname`

### Page View Event

Tracks a page navigation for Sitecore Personalize/CDP.

```tsx
pageView({
  language: 'en',
  page: pageName,
  channel: 'WEB',
  currency: 'USD',
  pageVariantId: variantId,
});
```

**Required fields:** `language`, `page`, `channel`, `currency`, `pageVariantId`

### Widget View Event

Tracks that search results were displayed to the user.

```tsx
widgetView({
  request: { keyword: searchQuery },
  entities: results.map((r) => ({ id: r.id, entity: 'content' })),
  widgetId: SEARCH_WIDGET_ID,
  pathname: window.location.pathname,
});
```

### Widget Item Click Event

Tracks a user clicking on a specific search result.

```tsx
widgetItemClick({
  request: { keyword: searchQuery },
  entity: { id: itemId, entity: 'content' },
  itemPosition: position,
  widgetId: SEARCH_WIDGET_ID,
  pathname: window.location.pathname,
});
```

### Facet Click Event

Tracks a user selecting a filter facet or changing a search category tab.

```tsx
widgetFacetClick({
  request: { keyword: searchQuery },
  filters: [{
    name: facetName,
    title: facetTitle,
    value: facetValue,
    valuePosition: position,
    displayName: facetValue,
    facetPosition: 0,
  }],
  widgetId: SEARCH_WIDGET_ID,
  pathname: window.location.pathname,
});
```

### Navigation Click Event

Tracks pagination interactions.

```tsx
widgetNavigationClick({
  itemPosition: pageNumber,
  widgetId: SEARCH_WIDGET_ID,
  pathname: window.location.pathname,
});
```

### Suggestion Click Event

Tracks a user clicking an autocomplete suggestion. Requires the user's active keyword wrapped in the `request` block.

```tsx
widgetSuggestionClick({
  request: { keyword: currentQuery }, // Must include this block for suggest tracking!
  filters: [{
    name: 'title_auto_complete',
    title: 'Suggested Search',
    value: suggestionText,
    valuePosition: position,
    displayName: suggestionText,
  }],
  widgetId: SUGGEST_WIDGET_ID,
  pathname: window.location.pathname,
});
```

## File Organization

Follow this structure for search analytics files:

```
src/
├── Bootstrap.tsx                              # SDK initialization
├── lib/
│   ├── search-analytics.ts                    # Centralized analytics module (GTM + widget events)
│   └── sitecore-identity-events.ts            # Browser ID resolution, identity events
└── components/
    └── Feature/SXA/
        ├── content-sdk/
        │   └── CdpPageView.tsx                    # Page view + entity view component
        └── vxa/
            ├── search/
            │   ├── SearchBase.tsx                  # Main search results (consumes analytics)
            │   ├── SearchHeader/SearchHeader.tsx   # Search input (fires submit/interaction)
            │   ├── SearchFacets/SearchFacets.tsx   # Filter checkboxes (fires facet click)
            │   ├── SearchTabs/SearchTabs.tsx       # Category tabs (fires facet click)
            │   ├── search.service.ts              # Search SDK service (uses browser ID)
            │   └── search.sdk.ts                  # Search orchestration layer
            ├── global-header/
            │   └──QuickSearch/QuickSearch.tsx     # Autocomplete (fires suggestion click)
            └── <custom>-search/
                └── <custom>SearchBase.tsx         # Additional custom search implementations
```

## Troubleshooting

| Issue | Cause | Fix |
|---|---|---|
| `widgetView` / `widgetItemClick` throws | SDK not initialized | Ensure `Bootstrap` renders before search components; verify `.addSearch()` is chained |
| Events fire in preview/edit mode | Missing page state check | Guard with `pageState !== LayoutServicePageState.Normal` |
| `getBrowserId()` returns empty | SDK not yet initialized when called | Add fallback ID generation; ensure async resolution |
| Widget events return 400 | Invalid `widgetId` | Verify env var matches Sitecore Search admin widget ID |
| Duplicate GTM events | Effect dependencies too broad | Use `resultsData` as the primary dependency, not query/tab/page |
| Missing `filter_clicked` data | Not tracking previous state | Use `useRef` to store previous facets/tab state |
