# Rent, comp, and multifamily workflow refinement

_Status: implemented in code; extension reload and live-site QA pending. Written 2026-08-11._

## Outcome

Make rent selection feel automatic when it can be, stable once the user takes control, and
clear for both single-rent and multi-rent properties. Improve the comp workflow without
weakening the safeguards that keep ambiguous listings out of the analysis.

This plan supersedes the relevant interaction rules in
[multifamily-unit-rents-plan.md](./multifamily-unit-rents-plan.md), especially its hard block on
saving a unit mix whose totals do not match the listing. Mismatched totals are now a warning the
user may override.

## Product rules

1. **Manual rent always wins.** Typing a rent or moving its slider makes that value user-owned.
   Later comp changes must not overwrite it.
2. **Automatic rent has an explicit source.** Before manual input, the panel may use a comp
   average or a captured estimate, but it must remember and communicate which one it used.
3. **Comp filters are suggestions, not gates.** The user may select any readable, valid rental
   result. Ambiguous or incomplete amounts remain blocked.
4. **Single Rent and Multi-Rent are visible modes.** Switching modes retains the inactive mode's
   data and makes restoration discoverable.
5. **Listing totals guide rather than dictate.** Bedroom and bathroom mismatches warn the user
   but do not prevent a legitimate unusual configuration from being saved.
6. **All supported comp sites are peers.** Redfin, Zillow, and Homes.com may remain active for
   the same subject property or unit group at the same time.

## 1. Rent value state and automatic defaults

Introduce a stored origin for every editable rent value. The exact schema should be finalized
with the storage migration, but it needs to represent at least:

```ts
type RentValueSource = 'unset' | 'estimate' | 'comp-average' | 'manual';
```

Moving a slider and typing a number are both `manual`. A unit group needs the same state as a
single property rent.

### Resolution order

1. Preserve a manual value.
2. If no manual value exists and valid comps exist, use their arithmetic average.
3. Otherwise, use a usable captured rent estimate.
4. Otherwise, leave the rent unset and ask the user to enter it.

Adding or removing a comp may update a `comp-average` value, but never a `manual` value. The
origin and value must survive panel closure, extension reload, enrichment, and unrelated comp
writes. Existing records without an origin require a conservative migration: a nonzero stored
rent should be treated as manual unless the app can prove it generated the value.

### Acceptance criteria

- A new property with a usable estimate begins with that estimate populated.
- Adding the first valid comp changes an untouched estimate to the comp average.
- Adding or removing comps continues updating a comp-derived rent.
- Typing a rent or moving the slider freezes it as manual.
- Comp changes never overwrite a manual value.
- Single-rent properties and individual unit groups obey the same rules.
- The UI identifies an automatic estimate or comp-derived value without adding visual clutter.

## 2. Rent-comp range and slider

Replace the current dot-only visualization with a single integrated range control:

- A horizontal min-to-max rent line.
- The adjustable selected-rent slider thumb sits directly on that line.
- Individual comps render as narrow vertical markers at their actual amounts.
- The selected rent is visually stronger than the comp markers.
- The comp average is labeled and visually distinct.
- The range expands to include all comps and any manual rent without clipping.
- Overlapping comps remain legible, for example through stacking, a count, or hover detail.
- Keyboard slider behavior and accessible labels remain intact.

The same component should support property-level rent and unit-group rent rather than creating
two visual systems.

### Acceptance criteria

- Minimum, maximum, average, comp positions, and selected rent are understandable at a glance.
- A value outside the initial range expands the range rather than snapping or clipping.
- A narrow 320px panel remains usable.
- Light mode, dark mode, and all font-size settings remain legible.
- The user's manual-selection state is updated by keyboard and pointer slider movement.

## 3. Unit Mix entry and rent modes

### Numeric entry

- Numeric fields must allow the initial `0` to be cleared.
- Clearing and typing `1` produces `1`, never `01`.
- Quantity and bedrooms remain whole numbers; bathrooms and rent retain their appropriate
  decimal behavior.
- Intermediate empty text is allowed while editing and normalized only on commit.

### Non-blocking total warnings

- Continue calculating `quantity x beds` and `quantity x baths` against listing totals.
- When totals mismatch, show the exact discrepancy.
- Change **Save Units** to a warning treatment.
- Keep **Save Units** enabled when the group data itself is structurally valid.
- Saving through a mismatch records the configuration without inventing listing facts.
- Matching totals restore the normal save treatment automatically.

### Explicit mode selector

Replace the implicit enable/disable interaction with a visible **Single Rent / Multi-Rent**
selector inside the Rent section.

- The current mode is immediately obvious.
- Switching to Single Rent retains the saved unit groups and unit-scoped comps.
- Switching to Multi-Rent visibly restores the retained configuration.
- Short supporting text explains that switching does not delete either rent setup.
- Avoid destructive wording for a reversible mode change.

### Acceptance criteria

- Users can discover both rent modes without entering the Unit Mix editor accidentally.
- A mismatched but legitimate configuration can be saved after a visible warning.
- Empty-field editing never produces leading-zero artifacts.
- Switching modes never loses groups, group rents, comps, or the single-rent value.

## 4. Cross-site comp sessions

Starting another source must extend the current comp hunt rather than replace it when the target
property, comp kind, and unit group are the same.

- Redfin, Zillow, and Homes.com tabs may contribute to one target concurrently.
- Every tab retains the correct subject property and optional unit group.
- Starting a genuinely different target replaces or ends the prior target deliberately and
  updates all affected tabs consistently.
- Session delivery must tolerate a newly opened tab completing navigation before the worker has
  finished recording it.
- **Done** should end the logical hunt across all participating source tabs.

### Acceptance criteria

- Open Zillow and Homes.com from the same unit group; both show comp mode for that group.
- Adding a comp from either source attaches it to the same target.
- Adding Redfin as a third source does not detach the other two.
- A second unit group's session never sends comps to the first group.
- Reloading one participating results tab restores the correct session banner and buttons.

## 5. Homes.com monthly-price validation

Homes.com currently renders at least two exact-rent shapes:

1. `$3,450` with an inline `Per Month` child.
2. `$2,100` with a sibling `Total Monthly Price` label.

The second form is currently parsed as a bare sale price and receives a red calculator. Update the
Homes.com adapter so the price facts include the sibling monthly label. Do not relax the shared
parser so broadly that unrelated bare prices become rent comps.

Continue rejecting:

- `From` or `Starting at` pricing.
- A `+` amount representing a multi-unit range.
- Contact-for-price listings.
- Listings missing identity, address, link, beds, or baths.

### Acceptance criteria

- Both exact Homes.com layouts above produce purple calculators.
- `Total Monthly Price` is stored as the exact displayed amount.
- Ambiguous range/from listings remain red and blocked.
- Search-card and detail-page validation agree.
- Recorded fixtures cover both layouts and the ambiguous counterexamples.

## Implementation order

1. Add the rent-origin model, migration, and pure resolution tests.
2. Fix numeric input buffering and make Unit Mix total mismatches non-blocking.
3. Add the explicit Single Rent / Multi-Rent selector and persistence tests.
4. Build the shared comp-range slider and replace both property and unit visualizations.
5. Change comp sessions from source-replacing to multi-source participation.
6. Fix the Homes.com `Total Monthly Price` extraction with recorded fixtures.
7. Run storage race tests, all-site content-driver tests, production build, and manual QA at
   320px and 440px panel widths.

## Done when

- Every acceptance criterion above is automated where practical and manually checked where it
  depends on live site behavior.
- Existing rent and comp data migrate without silent changes.
- Redfin, Zillow, and Homes.com complete the same subject/unit workflow.
- Full tests, lint, build, and extension reload QA pass.
