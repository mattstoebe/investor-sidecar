import { DEFAULT_CARD_METRICS, resolveCardMetrics } from './metrics';
import type { MetricKey } from './metrics';
import { DEFAULT_MODE, MODES, resolveMode } from './modes';
import type { GlobalParameters, ModeId } from './types';

export const CURRENT_PARAMS_VERSION = 4;

export const DEFAULT_GLOBAL_PARAMETERS: GlobalParameters = {
  percentDown: 20,
  downPaymentMode: 'percent',
  downPaymentDollars: 0,
  interestRate: 7,
  cardMetrics: { rental: DEFAULT_CARD_METRICS },
  mode: DEFAULT_MODE,
  isDarkMode: false,
  fontSize: 'standard',
  propertyTaxRate: null,
  vacancyRate: 0,
  maintenanceRate: 0,
  capExRate: 0,
  managementRate: 0,
  insuranceRate: 0.35,
  closingCostRate: 3,
  pmiRate: 0.5,
  holdMonths: 6,
  sellingCostRate: 7,
  maoRulePercent: 70,
  refiLtv: 75,
  refiRate: 7.5,
  refiCostRate: 2,
  seasoningMonths: 6,
  paramsVersion: CURRENT_PARAMS_VERSION
};

const RENT_SCALED_RATE_KEYS = ['vacancyRate', 'maintenanceRate', 'capExRate', 'managementRate'] as const;

export function migrateGlobalParams(stored: Partial<GlobalParameters>): GlobalParameters {
  const merged = { ...DEFAULT_GLOBAL_PARAMETERS, ...stored };
  if ((stored.paramsVersion ?? 0) < 2) {
    for (const key of RENT_SCALED_RATE_KEYS) merged[key] = 0;
    if (merged.interestRate > 0 && merged.interestRate < 1) merged.interestRate *= 100;
  }
  if (Array.isArray(merged.cardMetrics)) {
    merged.cardMetrics = { rental: merged.cardMetrics as MetricKey[] };
  } else if (!merged.cardMetrics || typeof merged.cardMetrics !== 'object') {
    merged.cardMetrics = {};
  }
  merged.mode = resolveMode(null, merged.mode).value;
  if (!['compact', 'standard', 'large'].includes(merged.fontSize)) merged.fontSize = 'standard';
  if (merged.downPaymentMode !== 'percent' && merged.downPaymentMode !== 'dollars') {
    merged.downPaymentMode = 'percent';
  }
  if (!Number.isFinite(merged.downPaymentDollars) || merged.downPaymentDollars < 0) {
    merged.downPaymentDollars = 0;
  }
  delete (merged as unknown as Record<string, unknown>).maxDown;
  merged.paramsVersion = CURRENT_PARAMS_VERSION;
  return merged;
}

export function cardMetricsFor(params: GlobalParameters, mode: ModeId): MetricKey[] {
  const definition = MODES[mode];
  return resolveCardMetrics(
    params.cardMetrics?.[mode],
    definition.metrics.map((metric) => metric.key),
    definition.defaultMetrics
  );
}
