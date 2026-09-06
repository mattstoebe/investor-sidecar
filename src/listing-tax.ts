import type { ListingTaxDetails, TaxHistoryEntry, TaxValueSource } from './types';
import type { PropertyTaxBaseline } from './property-tax-baselines';

const nonnegativeAmount = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** The site's purchase-price tax estimate, normalized to an annual amount. */
export function estimatedAnnualPropertyTax(
  tax: ListingTaxDetails | null | undefined
): number | null {
  const annual = nonnegativeAmount(tax?.estimatedAnnualAmount);
  if (annual !== null) return annual;

  const monthly = nonnegativeAmount(tax?.estimatedMonthlyAmount);
  return monthly === null ? null : monthly * 12;
}

export interface PropertyTaxResolution {
  annualAmount: number | null;
  selection: TaxValueSource;
  source: 'underwriting-baseline' | 'site-estimate' | 'rate' | 'paid-history' | 'missing';
  label: string;
  rate: number | null;
  historyYear: number | null;
  usesRate: boolean;
}

export const migrateTaxValueSource = (
  selection: TaxValueSource | null | undefined,
  storedRate: number | null | undefined,
  apiRate: number | null | undefined,
  zipBaseline?: Pick<PropertyTaxBaseline, 'effectiveRate'> | null
): TaxValueSource => {
  if (selection && selection !== 'recommended') return selection;
  const hasStoredRate = typeof storedRate === 'number' && Number.isFinite(storedRate);
  // Enrichment historically copied apiTaxRate into localParams.propertyTaxRate. That seed
  // was not a user opt-in, and can be identified while the original API value is present.
  const isApiSeed = hasStoredRate && typeof apiRate === 'number'
    && Number.isFinite(apiRate) && storedRate === apiRate;
  if (selection !== 'recommended' && hasStoredRate && !isApiSeed) return 'rate';
  if (zipBaseline && Number.isFinite(zipBaseline.effectiveRate)) return 'zip';
  return 'rate';
};

export const paidTaxHistoryOptions = (
  tax: ListingTaxDetails | null | undefined
): TaxHistoryEntry[] => {
  const entries = [...(tax?.history ?? [])];
  if (typeof tax?.year === 'number' && nonnegativeAmount(tax.annualAmount) !== null
    && !entries.some((entry) => entry.year === tax.year
      && nonnegativeAmount(entry.annualAmount) !== null)) {
    entries.push({
      year: tax.year,
      annualAmount: tax.annualAmount ?? null,
      assessedValue: tax.assessedValue ?? null
    });
  }
  const byYear = new Map<number, TaxHistoryEntry>();
  entries.forEach((entry) => {
    if (Number.isFinite(entry.year) && nonnegativeAmount(entry.annualAmount) !== null) {
      byYear.set(entry.year, entry);
    }
  });
  return [...byYear.values()].sort((a, b) => b.year - a.year);
};

export function resolvePropertyTax({
  tax,
  price,
  localRate,
  apiRate,
  globalRate,
  selection,
  historyYear,
  zipBaseline,
  zipRateOverride
}: {
  tax: ListingTaxDetails | null | undefined;
  price: number;
  localRate?: number | null;
  apiRate?: number | null;
  globalRate?: number | null;
  selection?: TaxValueSource | null;
  historyYear?: number | null;
  zipBaseline?: Pick<PropertyTaxBaseline,
    'zip' | 'effectiveRate' | 'confidence' | 'vintage' | 'selectedEvidence' | 'evidence'> | null;
  /** A house-level edit of the underwriting rate, expressed as a percent rather than a decimal. */
  zipRateOverride?: number | null;
}): PropertyTaxResolution {
  // A saved house-level rate predates the source selector and was already an explicit choice.
  const resolvedSelection = migrateTaxValueSource(selection, localRate, apiRate, zipBaseline);
  const localIsLegacyApiSeed = typeof localRate === 'number' && Number.isFinite(localRate)
    && typeof apiRate === 'number' && Number.isFinite(apiRate) && localRate === apiRate;
  const rate = typeof localRate === 'number' && Number.isFinite(localRate) && localRate >= 0
    && !localIsLegacyApiSeed
    ? localRate
    : typeof globalRate === 'number' && Number.isFinite(globalRate) && globalRate >= 0
      ? globalRate
      : null;
  const rateLabel = typeof localRate === 'number' && Number.isFinite(localRate)
    && !localIsLegacyApiSeed
    ? 'House manual tax rate'
    : 'Global manual tax rate';

  if (resolvedSelection === 'zip') {
    if (!zipBaseline) return {
      annualAmount: null,
      selection: resolvedSelection,
      source: 'missing',
      label: 'No underwriting tax baseline available',
      rate: null,
      historyYear: null,
      usesRate: false
    };
    const baselineRate = Number((zipBaseline.effectiveRate * 100).toFixed(6));
    const editedRate = nonnegativeAmount(zipRateOverride);
    const zipRate = editedRate ?? baselineRate;
    const selected = zipBaseline.selectedEvidence;
    const evidenceCount = zipBaseline.evidence?.length ?? 1;
    return {
      annualAmount: Number.isFinite(price) && price >= 0 ? price * zipRate / 100 : null,
      selection: resolvedSelection,
      source: 'underwriting-baseline',
      label: editedRate !== null
        ? `Underwriting rate · edited from ${selected?.geographyLabel ?? `ZIP ${zipBaseline.zip}`}`
        : `Underwriting estimate · ${selected?.geographyLabel ?? `ZIP ${zipBaseline.zip}`} · highest of ${evidenceCount} matched baseline${evidenceCount === 1 ? '' : 's'}`,
      rate: zipRate,
      historyYear: null,
      usesRate: true
    };
  }

  if (resolvedSelection === 'history') {
    const history = paidTaxHistoryOptions(tax);
    const targetYear = historyYear ?? history[0]?.year ?? null;
    const selected = history.find((entry) => entry.year === targetYear);
    const amount = nonnegativeAmount(selected?.annualAmount);
    return amount === null ? {
      annualAmount: null,
      selection: resolvedSelection,
      source: 'missing',
      label: targetYear ? `No paid tax found for ${targetYear}` : 'No paid tax history available',
      rate: null,
      historyYear: targetYear,
      usesRate: false
    } : {
      annualAmount: amount,
      selection: resolvedSelection,
      source: 'paid-history',
      label: `${targetYear} paid tax · manually selected`,
      rate: null,
      historyYear: targetYear,
      usesRate: false
    };
  }

  if (rate !== null && Number.isFinite(price) && price >= 0) return {
    annualAmount: price * rate / 100,
    selection: resolvedSelection,
    source: 'rate',
    label: `${rateLabel} (${rate.toFixed(2).replace(/\.00$/, '')}%)`,
    rate,
    historyYear: null,
    usesRate: true
  };

  return {
    annualAmount: null,
    selection: resolvedSelection,
    source: 'missing',
    label: 'Add a manual tax rate',
    rate: null,
    historyYear: null,
    usesRate: false
  };
}
