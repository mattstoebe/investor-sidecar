import { describe, expect, it } from 'vitest';
import {
  averageRent,
  evidenceRangeBounds,
  migrateRentValueSource,
  rentRangeBounds,
  resolveRentValue
} from '../src/rent-values';

describe('rent value ownership', () => {
  it('conservatively migrates an existing nonzero rent as manual', () => {
    expect(migrateRentValueSource(2400, undefined)).toBe('manual');
    expect(migrateRentValueSource(0, undefined)).toBe('unset');
    expect(migrateRentValueSource(2400, 'estimate')).toBe('estimate');
  });

  it('uses the arithmetic average of valid rents', () => {
    expect(averageRent([1800, 2100, 2400])).toBe(2100);
    expect(averageRent([0, Number.NaN, 1900])).toBe(1900);
    expect(averageRent([])).toBeNull();
  });

  it('prefers comps, then an estimate, until the user takes ownership', () => {
    expect(resolveRentValue({ value: 0, source: 'unset', compAmounts: [], estimate: 2250 }))
      .toEqual({ value: 2250, source: 'estimate' });
    expect(resolveRentValue({ value: 2250, source: 'estimate', compAmounts: [2000, 2600], estimate: 2250 }))
      .toEqual({ value: 2300, source: 'comp-average' });
    expect(resolveRentValue({ value: 2450, source: 'manual', compAmounts: [2000, 2600], estimate: 2250 }))
      .toEqual({ value: 2450, source: 'manual' });
  });

  it('updates a comp-derived rent when its comp set changes', () => {
    expect(resolveRentValue({ value: 2300, source: 'comp-average', compAmounts: [2100, 2400] }))
      .toEqual({ value: 2250, source: 'comp-average' });
    expect(resolveRentValue({ value: 2300, source: 'comp-average', compAmounts: [] }))
      .toEqual({ value: 0, source: 'unset' });
  });
});

describe('rent range bounds', () => {
  it('fits one realistic rent with the same 15% margin on both sides', () => {
    expect(rentRangeBounds([3000])).toEqual({ min: 2550, max: 3450 });
  });

  it('expands to the largest comp rather than the property purchase price', () => {
    expect(rentRangeBounds([3000, 2500, 4500])).toEqual({ min: 2100, max: 5200 });
  });

  it('uses a reasonable temporary scale only when no evidence exists', () => {
    expect(rentRangeBounds([0, null, Number.NaN])).toEqual({ min: 0, max: 5000 });
  });

  it('uses the same 15% evidence margin with sale-sized rounding', () => {
    expect(evidenceRangeBounds([500000], { increment: 5000, fallbackMax: 500000 }))
      .toEqual({ min: 425000, max: 575000 });
  });
});
