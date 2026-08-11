export type RentValueSource = 'unset' | 'estimate' | 'comp-average' | 'manual';

const SOURCES = new Set<RentValueSource>(['unset', 'estimate', 'comp-average', 'manual']);

/** Existing nonzero rents are user-owned unless storage explicitly proves otherwise. */
export function migrateRentValueSource(
  value: number | null | undefined,
  stored: unknown
): RentValueSource {
  if (SOURCES.has(stored as RentValueSource)) return stored as RentValueSource;
  return Number(value) > 0 ? 'manual' : 'unset';
}

export function averageRent(values: number[]): number | null {
  const usable = values.filter((value) => Number.isFinite(value) && value > 0);
  if (usable.length === 0) return null;
  return Math.round(usable.reduce((total, value) => total + value, 0) / usable.length);
}

/** Frames observed values with a symmetric margin, rounded to the scale's useful unit. */
export function evidenceRangeBounds(
  values: Array<number | null | undefined>,
  { increment, fallbackMax, margin = 0.15 }: {
    increment: number;
    fallbackMax: number;
    margin?: number;
  }
): { min: number; max: number } {
  const usable = values
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0);
  if (usable.length === 0) return { min: 0, max: fallbackMax };

  const smallest = Math.min(...usable);
  const largest = Math.max(...usable);
  const min = Math.max(0, Math.floor((smallest * (1 - margin)) / increment) * increment);
  const max = Math.ceil((largest * (1 + margin)) / increment) * increment;
  return {
    min,
    max: Math.max(max, min + increment * 2)
  };
}

/** A rent slider is an evidence scale, not a property-price ratio. */
export function rentRangeBounds(values: Array<number | null | undefined>): { min: number; max: number } {
  return evidenceRangeBounds(values, { increment: 50, fallbackMax: 5000 });
}

export function resolveRentValue({
  value,
  source,
  compAmounts,
  estimate
}: {
  value: number | null | undefined;
  source: RentValueSource;
  compAmounts: number[];
  estimate?: number | null;
}): { value: number; source: RentValueSource } {
  if (source === 'manual') return { value: Number(value) || 0, source };

  const compAverage = averageRent(compAmounts);
  if (compAverage !== null) return { value: compAverage, source: 'comp-average' };

  const usableEstimate = Number(estimate);
  if (Number.isFinite(usableEstimate) && usableEstimate > 0) {
    return { value: Math.round(usableEstimate), source: 'estimate' };
  }

  return { value: 0, source: 'unset' };
}
