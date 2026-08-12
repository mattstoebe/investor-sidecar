/**
 * A group of rentable units that share one layout and one underwritten market rent.
 * Quantity is what keeps an identical fourplex to one row rather than four copies.
 */
export interface RentUnitGroup {
  id: string;
  label?: string;
  quantity: number;
  beds: number;
  baths: number;
  monthlyRent: number | null;
  rentValueSource?: RentValueSource;
}

export interface UnitRentConfig {
  enabled: boolean;
  groups: RentUnitGroup[];
  /** The property-level rent to restore when Multi Rent is turned off. */
  singleRent?: number | null;
}

export interface UnitMixValidation {
  ready: boolean;
  groupErrors: string[];
  beds: { actual: number; expected: number | null; matches: boolean };
  baths: { actual: number; expected: number | null; matches: boolean };
}

/** Listing facts are strict totals. A range such as "1-2" is not a total we can enforce. */
export function listingUnitTotal(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const cleaned = String(value ?? '').replace(/,/g, '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function unitMixTotals(groups: RentUnitGroup[]): { beds: number; baths: number; rent: number } {
  return groups.reduce((total, group) => ({
    beds: total.beds + Number(group.quantity) * Number(group.beds),
    baths: total.baths + Number(group.quantity) * Number(group.baths),
    rent: total.rent + Number(group.quantity) * Number(group.monthlyRent ?? 0)
  }), { beds: 0, baths: 0, rent: 0 });
}

export function grossUnitRent(groups: RentUnitGroup[]): number {
  const value = unitMixTotals(groups).rent;
  return Number.isFinite(value) ? Math.round(value) : 0;
}

const sameNumber = (a: number, b: number) => Math.abs(a - b) < 0.001;

export function validateUnitMix(
  groups: RentUnitGroup[],
  listingBeds: string | number | null | undefined,
  listingBaths: string | number | null | undefined
): UnitMixValidation {
  const groupErrors: string[] = [];
  groups.forEach((group, index) => {
    const row = group.label?.trim() || `Unit type ${index + 1}`;
    if (!Number.isInteger(group.quantity) || group.quantity <= 0) {
      groupErrors.push(`${row} needs a whole-number quantity greater than zero.`);
    }
    if (!Number.isInteger(group.beds) || group.beds < 0) {
      groupErrors.push(`${row} needs a whole-number bedroom count of zero or greater.`);
    }
    if (!Number.isFinite(group.baths) || group.baths < 0) {
      groupErrors.push(`${row} needs a bathroom count of zero or greater.`);
    }
    if (group.monthlyRent !== null && (!Number.isFinite(group.monthlyRent) || group.monthlyRent < 0)) {
      groupErrors.push(`${row} rent must be empty or zero or greater.`);
    }
  });

  const totals = unitMixTotals(groups);
  const expectedBeds = listingUnitTotal(listingBeds);
  const expectedBaths = listingUnitTotal(listingBaths);
  const bedsMatch = expectedBeds === null || sameNumber(totals.beds, expectedBeds);
  const bathsMatch = expectedBaths === null || sameNumber(totals.baths, expectedBaths);

  return {
    // Listing totals are advisory. Some legitimate properties have unusual or incomplete
    // listing facts, so only the group rows themselves determine whether the draft can save.
    ready: groups.length > 0 && groupErrors.length === 0,
    groupErrors,
    beds: { actual: totals.beds, expected: expectedBeds, matches: bedsMatch },
    baths: { actual: totals.baths, expected: expectedBaths, matches: bathsMatch }
  };
}

export function rentUnitGroupLabel(group: RentUnitGroup, index?: number): string {
  const label = group.label?.trim();
  if (label) return label;
  return index === undefined ? `${group.beds} bd / ${group.baths} ba` : `Unit type ${index + 1}`;
}

let nextUnitGroupId = 0;

export function createRentUnitGroup(overrides: Partial<RentUnitGroup> = {}): RentUnitGroup {
  nextUnitGroupId += 1;
  return {
    id: `unit-${Date.now().toString(36)}-${nextUnitGroupId.toString(36)}`,
    label: '',
    quantity: 1,
    beds: 0,
    baths: 0,
    monthlyRent: null,
    ...overrides
  };
}

export function unitGroupForComp(
  config: UnitRentConfig | null | undefined,
  unitGroupId: string | null | undefined
): RentUnitGroup | null {
  if (!config?.enabled || !unitGroupId) return null;
  return config.groups.find((group) => group.id === unitGroupId) ?? null;
}
import type { RentValueSource } from './rent-values';
