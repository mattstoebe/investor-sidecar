# Multifamily unit rents and unit-scoped comps

_Implementation plan, 2026-08-10._

## Outcome

Add an optional, user-initiated **unit rent mode** to the existing Rent section. A user can
describe a duplex, triplex, fourplex, or other small multifamily property as groups of similar
units, collect rent comps for each group from Redfin, Zillow, or Homes.com, and use the group
rents to derive the property's gross monthly rent.

There is deliberately no automatic property classification or unit-mix extraction. Every
property retains the current single-rent workflow until the user clicks **Add units**.

## Product rules

1. **Single-family behavior is unchanged by default.** Unit UI is progressively disclosed
   inside the expanded Rent section.
2. **One row represents one unique layout.** `quantity = 4, beds = 2, baths = 1` represents
   four comparable 2/1 units without four repetitive rows.
   Bedrooms and quantity are whole numbers; bathrooms may be fractional.
3. **Listing totals are the validation boundary.** Before saving a unit mix, the sum of
   `quantity × beds` and `quantity × baths` must equal the listing's readable aggregate bed
   and bath totals. Missing/unreadable listing totals do not invent a constraint.
4. **Unit mode has one rent source of truth.** Gross monthly rent is derived from
   `Σ(quantity × monthlyRent)` and written to the existing `sliderValue`, so every current
   rental/BRRRR calculation continues to receive one monthly-rent number.
5. **Rent comps belong to a unit group.** A unit group's comp hunt uses its beds and baths,
   and captured comps are stored with that group's stable id. Sale comps remain property-level.
6. **All three sites are peers.** Every group offers Redfin, Zillow, and Homes.com through
   the existing source picker and adapter contract. No source is required to identify the
   subject as multifamily.
7. **The filter is a starting point, not a gate.** Searches open from the unit's beds and
   baths, but every readable rental result remains available. The user decides whether a
   nearby layout is a useful comp; its actual beds and baths stay visible and stored.
8. **No silent deletion.** Switching back to single rent disables unit mode but retains the
   saved groups and their comps, allowing the user to turn it back on without rebuilding work.

## Stored shape

```ts
interface RentUnitGroup {
  id: string;
  label?: string;
  quantity: number;
  beds: number;
  baths: number;
  monthlyRent: number | null;
}

interface UnitRentConfig {
  enabled: boolean;
  groups: RentUnitGroup[];
}

interface StoredLocalParams {
  // existing assumptions...
  unitRent?: UnitRentConfig | null;
}

interface Comp {
  // existing snapshot fields...
  unitGroupId?: string;
}
```

The structured configuration lives with the other per-house assumptions in `localParams`.
Existing records have no `unitRent` and therefore remain in single-rent mode. `unitGroupId`
is optional for backward compatibility and for property-level sale comps.

## Side-panel behavior

### Single rent

- Keep the existing editable rent field, slider, property-level rent comps, and calculations.
- Add a quiet **Add units** action beside the Rent comps heading.

### Unit editor

- Render compact fields for label (optional), quantity, beds, baths, and rent per unit.
- Add/remove unique layouts locally, without writing an invalid intermediate mix.
- Show a live accounting line: `4 of 4 bedrooms · 2 of 2 bathrooms`.
- Disable **Save units** until readable listing totals match and all group values are valid.
- On save, write the complete `unitRent` object and derived `sliderValue` in one worker
  mutation so storage never observes a group mix paired with the wrong total rent.

### Active unit mode

- Replace the property-level rent slider/comps with one compact block per unit group.
- Each block shows quantity, beds/baths, editable per-unit rent, its comp median/list, and
  Redfin/Zillow/Homes buttons.
- Choosing a dot or **Use median** changes that group's rent, then recomputes `sliderValue`.
- The collapsed Rent row shows the derived gross total and is not directly editable.
- **Use single rent instead** sets `unitRent.enabled = false` while retaining groups.

## Comp-session changes

1. The panel includes `unitGroupId` when starting a rent-comp session.
2. The worker looks the group up in the latest stored house. It never trusts beds/baths sent
   by the panel.
3. `buildCompUrl` receives the selected group's beds/baths and continues using its existing
   Redfin, Zillow, or Homes.com grammar.
4. The stored session includes a small unit-group snapshot for the page banner and context.
5. The shared content driver retains its price and listing-kind safety checks, but does not
   block a comp because its layout differs from the searched unit.
6. Captured rent comps receive `unitGroupId`; comp identity becomes
   `(source, propertyID, kind, unitGroupId)` so the same listing may be evaluated for separate
   groups without defeating deduplication inside either group.

## Implementation order

1. Add pure unit-rent helpers and tests for totals, validation, and derived gross rent.
2. Extend the TypeScript storage types and make stored analysis prefer the derived unit total
   when unit mode is enabled.
3. Add the compact draft editor, active group rows, and single/unit mode transitions.
4. Extend comp identity, panel filtering, source picker calls, worker session creation, page
   banner, click-time validation, and capture payloads with `unitGroupId`.
5. Cover Redfin, Zillow, and Homes.com through the shared-session path and existing URL tests.
6. Verify legacy houses/comps, undo, export, full tests, lint, production build, and the
   320–440px panel harness before manual extension reload.

## Acceptance criteria

- A legacy or new house with no unit configuration behaves exactly as before.
- A 4-bed/2-bath subject accepts `2 × 2/1` and rejects `2 × 3/1`.
- An asymmetric 3-bed/3-bath subject accepts `1 × 2/2 + 1 × 1/1`.
- A unit rent change immediately changes gross rent and all rental/BRRRR outputs.
- Every unit group can open Redfin, Zillow, and Homes.com searches using its own facts.
- The search starts from the unit's beds/baths, but the user may add any readable result;
  captured comps retain their actual beds/baths for comparison.
- A usable result shows a purple calculator. A result missing an identity, address, listing
  link, monthly rent, bed count, or bath count remains visible with a red calculator and is
  blocked with a specific explanation; square footage is optional.
- Two groups may independently reference the same source/property id; duplicates inside one
  group remain blocked.
- Disabling and re-enabling unit mode preserves groups and unit-scoped comps.
- Sale comp behavior and single-rent comp behavior remain unchanged.
- Full tests, lint, build, and narrow-panel visual checks pass.
