import { describe, expect, it } from 'vitest';
import {
  estimatedAnnualPropertyTax,
  migrateTaxValueSource,
  paidTaxHistoryOptions,
  resolvePropertyTax
} from '../src/listing-tax';

describe('listing tax estimates', () => {
  it('normalizes monthly payment estimates to an annual amount', () => {
    expect(estimatedAnnualPropertyTax({ estimatedMonthlyAmount: 508 })).toBe(6096);
  });

  it('prefers a directly reported annual estimate', () => {
    expect(estimatedAnnualPropertyTax({
      estimatedAnnualAmount: 6250,
      estimatedMonthlyAmount: 508
    })).toBe(6250);
  });

  it('does not promote paid history to a forward-looking estimate', () => {
    expect(estimatedAnnualPropertyTax({ annualAmount: 1582 })).toBeNull();
  });
});

describe('property tax source selection', () => {
  const zipBaseline = {
    zip: '60647', effectiveRate: 0.014, confidence: 'high' as const, vintage: 2024
  };
  const tax = {
    annualAmount: 1582,
    year: 2024,
    estimatedMonthlyAmount: 508,
    estimatedSourceLabel: 'Zillow payment estimate',
    history: [
      { year: 2023, annualAmount: 1500, assessedValue: 43010 },
      { year: 2024, annualAmount: 1582, assessedValue: 44900 }
    ]
  };

  it('defaults to the manual/global rate when no ZIP estimate exists', () => {
    expect(resolvePropertyTax({ tax, price: 400000, globalRate: 1.2 })).toMatchObject({
      annualAmount: 4800,
      selection: 'rate',
      source: 'rate',
      rate: 1.2,
      usesRate: true
    });
  });

  it('defaults to an underwriting baseline when available and supports a separate edited rate', () => {
    const resolved = resolvePropertyTax({ tax, price: 400000, globalRate: 1.2, zipBaseline });
    expect(resolved).toMatchObject({
      annualAmount: 5600,
      selection: 'zip',
      source: 'underwriting-baseline',
      usesRate: true
    });
    expect(resolved.rate).toBeCloseTo(1.4);
    expect(resolvePropertyTax({
      tax, price: 400000, globalRate: 1.2, zipBaseline,
      selection: 'zip', zipRateOverride: 1.6
    })).toMatchObject({ annualAmount: 6400, rate: 1.6, label: expect.stringContaining('edited') });
  });

  it('migrates a legacy Recommended selection to the underwriting estimate', () => {
    expect(resolvePropertyTax({
      tax, price: 400000, selection: 'recommended', zipBaseline
    })).toMatchObject({ selection: 'zip', source: 'underwriting-baseline', annualAmount: 5600 });
  });

  it('uses paid history only after a year is explicitly selected', () => {
    expect(resolvePropertyTax({
      tax, price: 400000, globalRate: 1.2, selection: 'history', historyYear: 2023
    })).toMatchObject({
      annualAmount: 1500,
      source: 'paid-history',
      historyYear: 2023,
      usesRate: false
    });
  });

  it('fails closed when the selected paid year disappears', () => {
    expect(resolvePropertyTax({
      tax, price: 400000, globalRate: 1.2, selection: 'history', historyYear: 2022
    })).toMatchObject({ annualAmount: null, source: 'missing', historyYear: 2022 });
  });

  it('preserves legacy explicit house rates as an opt-in rate selection', () => {
    expect(resolvePropertyTax({ tax, price: 400000, localRate: 2 })).toMatchObject({
      annualAmount: 8000,
      selection: 'rate',
      source: 'rate',
      usesRate: true
    });
  });

  it('does not mistake a legacy API-seeded rate for a manual opt-in', () => {
    expect(migrateTaxValueSource(undefined, 1.81, 1.81)).toBe('rate');
    expect(resolvePropertyTax({
      tax, price: 400000, localRate: 1.81, apiRate: 1.81, globalRate: 1.2
    })).toMatchObject({ selection: 'rate', source: 'rate', rate: 1.2, annualAmount: 4800 });
  });

  it('returns unique paid years newest first', () => {
    expect(paidTaxHistoryOptions(tax).map((entry) => entry.year)).toEqual([2024, 2023]);
  });
});
