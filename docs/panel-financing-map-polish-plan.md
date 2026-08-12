# Panel, financing, website feedback, and map reliability

_Status: implementation complete for items 1-7. Written 2026-08-11; Zillow coordinate
reliability remains the separate item 8 follow-up._

## Progress snapshot

- Structured metric explanations and the boundary-aware tooltip primitive are implemented.
- Website errors now enter a persisted, deduplicated Sidecar notice queue.
- Analyze buttons synchronize green saved state by source and property id.
- Redfin native popups stack above Sidecar pins. Homes.com pins stay in the native map host and
  only pins geometrically covered by an open native popup are temporarily hidden.
- Homes popup detection now lives in the Homes adapter; the shared driver contains only the
  generic rectangle-overlap rule, so no Homes selector leaks into cross-site orchestration.
- The down-payment redesign now uses explicit percent/dollar modes globally and per property;
  legacy `maxDown` caps are removed by the v4 settings migration.
- Compact, Standard, and Large text-size preferences are implemented and persisted.
- Per-card metric selections are implemented with a one-click return to global defaults.
- Successful website captures now use a one-second transient Sidecar toast; errors remain in
  the durable Sidecar notice flow and no website bubble can be clipped.
- Live QA after extension reload confirmed build `2026-08-11.2` on Redfin, Homes.com, and Zillow.
  Redfin rendered one calculator per result with no duplicates; Homes.com rendered its result
  calculators and Sidecar map pin; Zillow loaded once without a challenge and injected the
  current build. Its passive tab was intentionally not attached to the active comp session.
- The full automated suite passes (33 files, 815 tests), the production build succeeds, and
  `git diff --check` is clean.
- Zillow coordinate investigation remains a separate follow-up phase.

## Outcome

Make the Sidecar easier to read and trust, make financing entry match how users think about cash
down, and move important feedback out of fragile website overlays. Correct map layering on Redfin
and Homes.com while treating Zillow coordinate capture as its own reliability phase.

## Product rules

1. **Interactive text receives priority.** Buttons, inputs, selectors, and warnings must be more
   legible than secondary metadata.
2. **Financing changes financing outputs, not NOI or cap rate.** The interface must make that
   boundary explicit.
3. **The side panel owns durable feedback.** Website-injected controls stay lightweight; complete
   errors appear in Sidecar where they cannot be clipped by third-party layouts.
4. **Saved state is consistent within a source.** Search, map, and detail calculators for the same
   source/property id agree that the house is already saved.
5. **Website popups beat Sidecar pins.** Sidecar pins remain above ordinary markers but below an
   open native property card.
6. **Coordinate writes are conservative.** Never attach coordinates to a house unless the page
   evidence identifies the same property.

## 1. Down-payment entry redesign

Remove **Max cash down** and replace the down-payment experience with an explicit entry mode:

- Percentage entry.
- Dollar entry.
- A visible switch between the two.
- A read-only equivalent in the inactive format.
- The actual down payment, loan amount, and payment used in the calculation remain visible.

The storage design must support a global default and a per-property override without making a
fixed dollar amount look like a percentage. Removing `maxDown` requires a versioned migration;
existing `maxDown` values must not continue silently capping loans after the field disappears.

### Calculation requirements

- Percentage mode: `down payment = price x percent / 100`.
- Dollar mode: `effective percent = dollars / price x 100`.
- Clamp down payment to the valid range from zero through purchase price and show the normalized
  value after commit.
- Recalculate loan amount, mortgage P&I, PMI, cash flow, DSCR, total cash invested, and
  cash-on-cash return.
- Do not change operating NOI or cap rate when only financing changes.

### Acceptance criteria

- Switching modes preserves the economic amount apart from normal rounding.
- A `$5,000` down payment on a `$900,000` property produces a loan based on `$895,000` and visibly
  changes the financing outputs.
- Property-level overrides still take precedence over global defaults.
- A stored legacy `maxDown` no longer applies after migration.
- Rental, Flip, and BRRRR acquisition calculations receive the intended amount.

## 2. Metric explanation formatting

Keep the information icons, but render their content as structured explanations rather than one
sentence-like formula string.

Recommended tooltip structure:

```text
Cap Rate
(Annual NOI / Purchase Price) x 100
Financing is not included.
```

- Use a metric name, formula line, and optional note.
- Use parentheses wherever order of operations could be unclear.
- Allow formula tokens or structured fields in the metric registry instead of requiring each
  definition to encode visual formatting into one string.
- Preserve hover and keyboard-focus behavior.
- Keep tooltips within the panel at narrow widths.

### Acceptance criteria

- Every Rental, Flip, and BRRRR metric has a readable formula.
- Cap rate explicitly says financing is excluded.
- DSCR identifies the debt-service convention being used.
- Tooltips do not clip, overlap controls, or depend on pointer hover alone.

## 3. Font size and interactive hierarchy

Add a persisted application font-size preference with three levels:

- **Compact**
- **Standard**
- **Large**

Apply it through a small set of root CSS variables or semantic size classes rather than scattered
conditional class strings. Increase clarity primarily for buttons, input labels, input values,
tabs, selectors, validation messages, and other actionable elements. Secondary facts may remain
smaller.

### Acceptance criteria

- The preference applies across property cards, parameters, Unit Mix, comp controls, tooltips,
  errors, and empty states.
- It persists across panel closure and extension reload.
- Large mode remains usable at a 320px panel width.
- No mode causes clipped inputs, overlapping buttons, or lost focus indicators.
- Click targets remain comfortably sized even in Compact mode.

## 4. Sidecar-owned errors and notifications

Create a small worker-backed notification queue for website-originated errors. The injected page
button remains red when invalid, but clicking it sends a structured error to the panel instead of
depending on a website tooltip or toast.

Suggested payload fields:

```ts
interface SidecarNotice {
  id: string;
  severity: 'info' | 'warning' | 'error';
  source: 'redfin' | 'zillow' | 'homes';
  propertyID?: string | null;
  address?: string | null;
  unitGroupId?: string | null;
  message: string;
  createdAt: number;
}
```

- Persist notices long enough to survive a closed panel.
- Show the website, property, optional unit group, and exact reason.
- Support multiple notices without overwriting earlier failures.
- Provide individual dismiss actions and a bounded retention policy.
- Avoid duplicating the same notice on repeated clicks unless the prior one was dismissed or is
  old enough to be useful again.

### Acceptance criteria

- Clicking a red calculator produces a complete Sidecar message.
- Closing and reopening the panel still shows an undelivered error.
- Multiple failures remain independently dismissible.
- Website UI no longer needs a large error surface that can be clipped.

## 5. Saved Analyze state synchronization

Every Analyze calculator representing an already-saved property should render green.

- Match at minimum by `source + propertyID`.
- Apply the state to search-result cards, map popups, and property-detail pages.
- React to storage changes without requiring navigation or a page reload.
- Navigating from a saved card to its detail page must preserve the green state.
- Clicking an already-saved calculator must not create a duplicate.
- Cross-platform address matching is explicitly deferred until a safe property-identity design
  exists.

### Acceptance criteria

- Save from a Redfin result, then open its Redfin detail page: both calculators are green.
- Repeat within Zillow and Homes.com.
- Removing a house returns its related calculators to the unsaved state.
- Duplicate storage records are not created by repeated clicks.

## 6. Tooltip boundary handling

Fix **Location unavailable** and use the same boundary-aware primitive for other panel tooltips.

- Keep the complete tooltip inside the visible panel bounds.
- Flip horizontal and vertical placement when an edge would clip it.
- Account for scroll containers and cards near the bottom of the viewport.
- Recalculate under Compact, Standard, and Large font settings.
- Prefer one reusable tooltip/notice primitive over one-off positioning rules.

## 7. Redfin and Homes.com map z-order

Zillow's native popup layering is already correct and must remain unchanged. On Redfin and
Homes.com, selected native property cards currently render below Sidecar's pink pins.

Required stacking order:

1. Open/selected native property card or info window.
2. Sidecar pink pins.
3. Ordinary native map markers and tiles.

Use site-specific CSS or containers because each site creates different stacking contexts. Test
default, hover, selected, and open-popup states. Do not globally lower Zillow pins.

### Acceptance criteria

- Redfin property cards fully cover intersecting Sidecar pins.
- Homes.com info windows fully cover intersecting Sidecar pins.
- Sidecar pins remain usable when no native card is open.
- Zillow behavior is visually unchanged.

## 8. Zillow coordinate reliability

Treat this as a separate phase within this plan. Zillow SPA navigation can leave embedded result
data describing a previous search, so coordinates must be joined only through current, verified
property identity.

### Investigation order

1. Record current result-card, map-marker, embedded-state, and detail-page shapes across an initial
   load, filter change, map pan, and pagination/scroll.
2. Measure which sources stay current after SPA navigation.
3. Prefer direct current-card or current-marker identity matches.
4. Use embedded data only when its result IDs intersect the visible/current listing set.
5. Make detail-page enrichment a reliable fallback.
6. Verify storage merges add coordinates without overwriting newer local parameters or comps.

### Acceptance criteria

- A coordinate is never copied from stale Zillow state to a different property.
- Current result cards capture coordinates whenever current map/page evidence exposes them.
- **Enrich** backfills coordinates from a matching detail page.
- The map icon becomes usable immediately after a successful backfill.
- Tests cover initial load, SPA navigation, filters, map movement, detail enrichment, and merge
  races.

## Implementation order

1. Redesign and migrate down-payment entry.
2. Introduce structured metric explanations and a boundary-aware tooltip primitive.
3. Add the root font-size preference and visual regression harness states.
4. Add worker-backed notices and route injected-page errors into Sidecar.
5. Synchronize saved calculator states within each platform.
6. Correct Redfin and Homes.com stacking without changing Zillow.
7. Run the Zillow coordinate investigation, then implement only against verified sources.
8. Complete the all-site/manual matrix, full tests, lint, and production build.

## Done when

- All acceptance criteria are automated where practical and manually verified on live sites.
- Stored settings migrate without invisible financing clamps or lost overrides.
- The panel remains usable at 320px in every font setting.
- Redfin, Zillow, and Homes.com pass the saved-state, error-feedback, and map regression matrix.
