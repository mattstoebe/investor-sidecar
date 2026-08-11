import { describe, expect, it } from 'vitest';
import {
  createRentUnitGroup,
  grossUnitRent,
  listingUnitTotal,
  unitGroupForComp,
  unitMixTotals,
  validateUnitMix
} from '../src/unit-rents';

describe('unit rents', () => {
  const group = (overrides: Record<string, unknown> = {}) => ({
    id: 'a', label: '', quantity: 2, beds: 2, baths: 1, monthlyRent: 1450,
    ...overrides
  });

  it('groups identical units and derives the gross monthly rent', () => {
    const groups = [group(), group({ id: 'b', quantity: 1, beds: 1, baths: 1, monthlyRent: 950 })];
    expect(unitMixTotals(groups)).toEqual({ beds: 5, baths: 3, rent: 3850 });
    expect(grossUnitRent(groups)).toBe(3850);
  });

  it('accepts equal and asymmetric mixes whose beds and baths add to the listing', () => {
    expect(validateUnitMix([group()], '4', '2').ready).toBe(true);
    expect(validateUnitMix([
      group({ id: 'a', quantity: 1, beds: 2, baths: 2 }),
      group({ id: 'b', quantity: 1, beds: 1, baths: 1 })
    ], '3', '3').ready).toBe(true);
  });

  it('warns about listing-total mismatches without blocking a structurally valid mix', () => {
    const wrongBeds = validateUnitMix([group({ beds: 3 })], '4', '2');
    expect(wrongBeds.ready).toBe(true);
    expect(wrongBeds.beds).toEqual({ actual: 6, expected: 4, matches: false });

    const wrongBaths = validateUnitMix([group({ baths: 1.5 })], '4', '2');
    expect(wrongBaths.ready).toBe(true);
    expect(wrongBaths.baths).toEqual({ actual: 3, expected: 2, matches: false });
  });

  it('skips a listing-total check when the site did not provide a strict number', () => {
    expect(listingUnitTotal('1-2')).toBeNull();
    expect(listingUnitTotal('')).toBeNull();
    expect(validateUnitMix([group()], null, 'unknown').ready).toBe(true);
  });

  it('allows rent to remain empty while the user searches for comps', () => {
    const result = validateUnitMix([group({ monthlyRent: null })], '4', '2');
    expect(result.ready).toBe(true);
    expect(grossUnitRent([group({ monthlyRent: null })])).toBe(0);
  });

  it('rejects invalid quantities and negative fields', () => {
    const result = validateUnitMix([group({ quantity: 1.5, beds: -1, baths: -1, monthlyRent: -1 })], null, null);
    expect(result.ready).toBe(false);
    expect(result.groupErrors).toHaveLength(4);
  });

  it('requires whole-number bedrooms per unit', () => {
    const result = validateUnitMix([group({ beds: 1.5 })], '3', '2');

    expect(result.ready).toBe(false);
    expect(result.groupErrors.join(' ')).toMatch(/whole-number bedroom/i);
  });

  it('creates stable-in-record ids and resolves only active groups for comp sessions', () => {
    const created = createRentUnitGroup({ beds: 2, baths: 1 });
    expect(created.id).toMatch(/^unit-/);
    const config = { enabled: true, groups: [created] };
    expect(unitGroupForComp(config, created.id)).toBe(created);
    expect(unitGroupForComp({ ...config, enabled: false }, created.id)).toBeNull();
    expect(unitGroupForComp(config, 'missing')).toBeNull();
  });
});
