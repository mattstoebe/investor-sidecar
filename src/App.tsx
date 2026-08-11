import { useState, useEffect, useMemo, useRef, useCallback, useId, lazy, Suspense } from 'react'
import { parseMoney } from './analysis';
import type { DownPaymentMode, OperatingBreakdown } from './analysis';
// Lazy so recharts stays out of the panel's initial bundle; see RentChart.tsx.
const RentChart = lazy(() => import('./RentChart'));
import { buildWorkbook } from './export';
import type { ExportSheet, FormulaCell, WorkbookCell } from './export';
import {
  METRICS,
  TONE_CLASSES,
  CARD_METRIC_COUNT,
  DEFAULT_CARD_METRICS,
  resolveCardMetrics
} from './metrics';
import type { MetricKey, StatTone } from './metrics';
import {
  MODES, DEFAULT_MODE, resolveMode, hasMultipleModes, MODE_IDS,
  analyzeStoredHouse, storedOverrides, missingRequirement
} from './modes';
import type { ModeId, SectionDef, ModeOverrides } from './modes';
import { useHouseParams } from './useHouseParams';
import { PARAMS, inheritedValue } from './params';
import type { ParamKey } from './params';
import UnitMixEditor from './UnitMixEditor';
import RentRangeControl from './RentRangeControl';
import BoundedTooltip from './BoundedTooltip';
import {
  averageRent,
  evidenceRangeBounds,
  migrateRentValueSource,
  rentRangeBounds,
  resolveRentValue
} from './rent-values';
import type { RentValueSource } from './rent-values';
import {
  compListingLinks,
  mergeDuplicateComps,
  samePhysicalComp
} from '../public/scripts/comp-dedupe.js';
import {
  grossUnitRent,
  rentUnitGroupLabel,
  validateUnitMix
} from './unit-rents';
import type { RentUnitGroup, UnitRentConfig } from './unit-rents';

export type { RentUnitGroup, UnitRentConfig } from './unit-rents';

export type PanelFontSize = 'compact' | 'standard' | 'large';
const PANEL_FONT_PIXELS: Record<PanelFontSize, number> = {
  compact: 14,
  standard: 16,
  large: 18
};

export const PRIVACY_CONSENT_VERSION = 1;
const PRIVACY_CONSENT_KEY = 'privacyConsentVersion';
const PRIVACY_POLICY_URL = 'https://mattstoebe.github.io/investor-sidecar/PRIVACY';

interface RentEstimate {
  min: number;
  iqrlow: number;
  mid: number;
  iqrhigh: number;
  max: number;
}

export interface TaxHistoryEntry {
  year: number;
  annualAmount: number | null;
  assessedValue: number | null;
  landValue?: number | null;
  improvementValue?: number | null;
}

export interface ListingTaxDetails {
  annualAmount?: number | null;
  year?: number | null;
  assessedValue?: number | null;
  landValue?: number | null;
  improvementValue?: number | null;
  estimatedMonthlyAmount?: number | null;
  sourceKind?: 'public-history' | 'listing-reported' | 'payment-estimate';
  sourceLabel?: string;
  history?: TaxHistoryEntry[];
}

export interface ListingDetails {
  schemaVersion?: number;
  enrichedAt?: number;
  source?: 'redfin' | 'zillow' | 'homes';
  listingStatus?: 'active' | 'pending' | 'sold' | 'rental' | 'off-market' | null;
  propertyType?: string | null;
  yearBuilt?: number | null;
  lotSizeSqft?: number | null;
  parkingSpaces?: number | null;
  stories?: number | null;
  daysOnMarket?: number | null;
  listedDate?: string | null;
  mlsId?: string | null;
  brokerage?: string | null;
  description?: string | null;
  tax?: ListingTaxDetails;
  extraFacts?: Array<{ label: string; value: string }>;
}

/**
 * A comparable listing the user clipped from a rent/sold search on the site the subject
 * house was captured from. A snapshot, like the house itself -- never re-scraped.
 * Written by the worker via `addComp`/`removeComp`; see docs/comp-workflow.md.
 */
export interface Comp {
  source: 'redfin' | 'zillow' | 'homes';
  propertyID: string;
  kind: 'rent' | 'sold';
  address: string;
  /** Parsed monthly rent (rent comp) or price (sold comp). */
  amount: number;
  /**
   * What the site called the number. Non-disclosure states (TX) never show a sold price;
   * `last-list` is the honest fallback and must render distinctly from a real sold price.
   */
  amountLabel: 'rent' | 'list' | 'sold' | 'last-list';
  /** Sale comps may be active listings; missing means a legacy sold comp. */
  listingStatus?: 'active' | 'sold';
  beds: string;
  baths: string;
  sqft: string;
  url: string;
  /** Alternate website listings retained when address dedupe merges a physical comp. */
  listingLinks?: Array<{
    source: 'redfin' | 'zillow' | 'homes';
    propertyID?: string;
    url: string;
  }>;
  /** From the card sash, sold comps only. */
  soldDate?: string | null;
  capturedAt: number;
  /** Rent comps are scoped to one manually-defined unit layout. Absent on legacy,
   * property-level rent comps and every sale comp. */
  unitGroupId?: string;
}

type CompSearchSource = 'redfin' | 'zillow' | 'homes';
type MapVisibilityState = { defaultVisible: boolean; exceptions: string[] };

const COMP_SEARCH_SOURCES: Array<{ id: CompSearchSource; label: string; className: string }> = [
  { id: 'redfin', label: 'Redfin', className: 'text-red-600 dark:text-red-400' },
  { id: 'zillow', label: 'Zillow', className: 'text-blue-600 dark:text-blue-400' },
  { id: 'homes', label: 'Homes', className: 'text-emerald-600 dark:text-emerald-400' }
];

export interface House {
  /** Which site this was captured from. Absent on records saved before multi-site
   *  support, which were all Redfin -- houseKey() defaults accordingly. */
  source?: 'redfin' | 'zillow' | 'homes';
  address: string;
  price: string;
  beds: string;
  baths: string;
  sqft: string;
  propertyID: string;
  url: string;
  /** May be absent when a results page does not expose a coordinate record for this listing. */
  latitude: number | null;
  longitude: number | null;
  /**
   * Written by the tax/rent service, which was removed before the store release and is
   * coming back with real auth (see the header of public/scripts/background.js). Nothing
   * populates these today, so they are absent on every house captured by this build --
   * but the panel still renders them when present, which is what keeps restoring the
   * service a server-side change rather than a panel rewrite. Old stored records may
   * still carry them.
   */
  rentEstimate?: RentEstimate | null;
  rentError?: string | null;
  apiTaxRate?: number | null;
  taxError?: string | null;
  hoa?: number;
  /** Canonical facts captured from the listing's full detail page. */
  details?: ListingDetails;
  /**
   * Bumped by the worker on every write to this house, and stamped with the id of whoever
   * caused it. Together they let a card tell a write it made itself -- which it must ignore,
   * having newer keystrokes in hand -- from one it didn't, which it must adopt. Absent on
   * records written before revisions existed; missing counts as 0. See stampRevision in
   * public/scripts/house-storage.js and src/useHouseParams.ts.
   */
  rev?: number;
  lastWriter?: string | null;
  localParams?: StoredLocalParams;
  /**
   * Rent/sold comps the user clipped for this house. Written without bumping `rev` --
   * see docs/comp-workflow.md rule A1 -- so a comp landing never discards keystrokes
   * mid-debounce in this or any other mounted card.
   */
  comps?: Comp[];
}

/**
 * Per-house overrides as they sit in storage: any param the registry defines, plus the mode.
 *
 * Keyed off ParamKey rather than spelled out, so a mode's new field needs no edit here.
 * Partial throughout because absent and null differ -- absent means untouched, null means the
 * user cleared it and chose to inherit.
 */
export type StoredLocalParams = {
  /** Per-house calculator mode; null inherits the panel-level one. */
  mode?: ModeId | null;
  /** Monthly rent, under the key it has had since a slider was the only way to set it. */
  sliderValue?: number;
  /** Whether the property-level rent is automatic or has been claimed by the user. */
  rentValueSource?: RentValueSource;
  /** Optional, user-initiated unit-rent workflow. Disabled configurations retain their
   * groups so switching back to a single rent never destroys comp work. */
  unitRent?: UnitRentConfig | null;
  /** Optional per-strategy metric choices for this card. Missing modes inherit global. */
  cardMetrics?: Partial<Record<ModeId, MetricKey[]>>;
  /** Per-house down-payment input style; null inherits the panel default. */
  downPaymentMode?: DownPaymentMode | null;
  /** Per-house dollar amount when downPaymentMode is dollars; null inherits its default. */
  downPaymentDollars?: number | null;
} & Partial<Record<Exclude<ParamKey, 'monthlyRent'>, number | null>>;

/**
 * Investing assumptions that apply to every house unless a specific listing overrides
 * them in its own Purchase/Expenses dropdown. Keeping these here (rather than baked
 * into each house) is what lets a new capture compute a credible answer immediately.
 */
export interface GlobalParameters {
  percentDown: number;
  downPaymentMode: DownPaymentMode;
  downPaymentDollars: number;
  interestRate: number;
  /**
   * Which metrics a card's one-line strip shows, per mode. UI-only; the math layer ignores it.
   *
   * Per mode because the selection cannot be shared: a card showing a flip has no DSCR and no
   * cap rate to display, so one global list of rental keys is meaningless the moment a second
   * mode exists. Migrated from the old flat array by v3.
   */
  cardMetrics: Partial<Record<ModeId, MetricKey[]>>;
  /** Panel-level calculator mode, overridable per house via localParams.mode. */
  mode: ModeId;
  isDarkMode: boolean;
  /** Persisted panel density. Applied at the rem root so text and click targets scale together. */
  fontSize: PanelFontSize;
  propertyTaxRate?: number | null;
  vacancyRate: number;
  maintenanceRate: number;
  capExRate: number;
  managementRate: number;
  insuranceRate: number;
  /** % of price, added to cash invested (not an ongoing expense). */
  closingCostRate: number;
  /** Annual % of loan amount, applied automatically only when down payment < 20%. */
  pmiRate: number;

  // Flip and BRRRR defaults. Held here for the same reason every other assumption is: they
  // describe how the user invests in general, so a house captured under one of those modes
  // computes something credible before any per-house figure is entered. The two that cannot
  // be defaulted -- after-repair value and rehab budget -- are deliberately absent.
  /** Purchase to sale, in months, including time on market. */
  holdMonths: number;
  /** Agent, title and concessions as a % of the sale price. */
  sellingCostRate: number;
  /** The % of ARV the 70% rule allows before rehab. Markets run 65-75. */
  maoRulePercent: number;
  /** How much of the after-repair value a refinance covers. */
  refiLtv: number;
  refiRate: number;
  /** Refinance costs as a % of the new loan. */
  refiCostRate: number;
  /** Months a lender makes you wait after the rehab before lending against the new value. */
  seasoningMonths: number;
  /** Schema version of stored assumptions, so a defaults change can be applied once. */
  paramsVersion?: number;
}

/**
 * Bump when a defaults change must reach users who already have stored settings, and add
 * the corresponding step to migrateGlobalParams.
 */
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
    if (merged.interestRate > 0 && merged.interestRate < 1) {
      merged.interestRate *= 100;
    }
  }
  if (Array.isArray(merged.cardMetrics)) {
    merged.cardMetrics = { rental: merged.cardMetrics as MetricKey[] };
  } else if (!merged.cardMetrics || typeof merged.cardMetrics !== 'object') {
    merged.cardMetrics = {};
  }
  merged.mode = resolveMode(null, merged.mode).value;
  if (!['compact', 'standard', 'large'].includes(merged.fontSize)) {
    merged.fontSize = 'standard';
  }
  if (merged.downPaymentMode !== 'percent' && merged.downPaymentMode !== 'dollars') {
    merged.downPaymentMode = 'percent';
  }
  if (!Number.isFinite(merged.downPaymentDollars) || merged.downPaymentDollars < 0) {
    merged.downPaymentDollars = 0;
  }
  // v4 removes the old max-cash cap. It silently changed leverage without changing the
  // visible percent, so old values are deliberately discarded rather than reinterpreted.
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

function MetricSelects({ mode, selected, onChange, idPrefix = 'cardMetric', ariaPrefix = 'Card metric' }: {
  mode: ModeId;
  selected: MetricKey[];
  onChange: (metrics: MetricKey[]) => void;
  idPrefix?: string;
  ariaPrefix?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: CARD_METRIC_COUNT }, (_, slot) => (
        <select
          key={slot}
          id={`${idPrefix}${slot}Input`}
          aria-label={`${ariaPrefix} ${slot + 1}`}
          className="rounded border border-gray-300 bg-white p-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          value={selected[slot]}
          onChange={(event) => {
            const next = [...selected];
            const chosen = event.target.value as MetricKey;
            // Picking a metric already in another slot swaps the two, preventing a
            // duplicate while preserving the user's other choice.
            const existing = next.indexOf(chosen);
            if (existing !== -1) next[existing] = next[slot];
            next[slot] = chosen;
            onChange(next);
          }}
        >
          {MODES[mode].metrics.map((metric) => (
            <option key={metric.key} value={metric.key}>{metric.longLabel}</option>
          ))}
        </select>
      ))}
    </div>
  );
}

const SITE_NAMES: Record<'redfin' | 'zillow' | 'homes', string> = {
  redfin: 'Redfin',
  zillow: 'Zillow',
  homes: 'Homes.com'
};

export const houseKey = (house: Pick<House, 'propertyID'> & { source?: string }) =>
  `${house.source || 'redfin'}:${house.propertyID}`;

const houseHasMapCoordinates = (house: Pick<House, 'latitude' | 'longitude'>) =>
  Number.isFinite(house.latitude) && Number.isFinite(house.longitude);

const compKey = (comp: Comp) => [
  comp.source, comp.propertyID, comp.kind,
  comp.kind === 'rent' ? (comp.unitGroupId ?? '') : ''
].join(':').replace(/:$/, '');

const formatMoney = (value: number) =>
  value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatPercent = (value: number | null, digits = 1) =>
  value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(digits)}%`;

const displayPrice = (raw: string | number | null | undefined) => {
  const parsed = parseMoney(raw);
  if (parsed !== null) return `$${parsed.toLocaleString()}`;
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  return text || '—';
};

function useNumericTextBuffer(
  value: number | null,
  onChange: (value: number | null) => void,
  { min, max, format, onCommit }: {
    min?: number;
    max?: number;
    format?: (value: number) => string;
    onCommit?: () => void;
  } = {}
) {
  const display = (v: number | null) => (v === null || v === undefined ? '' : (format ? format(v) : String(v)));
  const [text, setText] = useState(display(value));
  const lastEmitted = useRef(value);

  useEffect(() => {
    if (value !== lastEmitted.current) {
      setText(display(value));
      lastEmitted.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const handleInput = (raw: string) => {
    setText(raw);

    const cleaned = raw.trim().replace(/[$,\s]/g, '');
    if (cleaned === '' || cleaned === '-') {
      lastEmitted.current = null;
      onChange(null);
      return;
    }

    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;

    let clamped = parsed;
    if (min !== undefined) clamped = Math.max(clamped, min);
    if (max !== undefined) clamped = Math.min(clamped, max);
    lastEmitted.current = clamped;
    onChange(clamped);
  };

  const handleBlur = () => {
    const committed = lastEmitted.current;
    const cleaned = text.trim().replace(/[$,\s]/g, '');
    const typed = cleaned === '' || cleaned === '-' ? null : Number(cleaned);
    const agrees = committed === null
      ? typed === null
      : Number.isFinite(typed) && typed === committed;

    if (agrees) {
      if (format && committed !== null) setText(format(committed));
    } else {
      setText(display(committed));
    }
    onCommit?.();
  };

  return { text, handleInput, handleBlur };
}

function ParamField({
  paramKey, value, globals, onChange, onCommit, testId, placeholder
}: {
  paramKey: ParamKey;
  value: number | null;
  globals: GlobalParameters;
  onChange: (value: number | null) => void;
  onCommit?: () => void;
  testId?: string;
  placeholder?: string;
}) {
  const def = PARAMS[paramKey];
  const inherited = inheritedValue(paramKey, globals);
  const isMoney = def.unit === 'dollar';
  const { text, handleInput, handleBlur } = useNumericTextBuffer(value, onChange, {
    min: 0,
    max: def.max,
    format: isMoney ? (v) => `$${v.toLocaleString()}` : undefined,
    onCommit
  });
  const isOverridden = value !== null && value !== undefined;
  const suffix = def.unit === 'percent' ? '%' : def.unit === 'months' ? 'mo' : null;

  return (
    <div className="flex items-center gap-2">
      {inherited !== null && (
        <span
          title={isOverridden ? 'Overridden for this house' : 'Inherited from global defaults'}
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${isOverridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        />
      )}
      <label className="text-sm text-gray-600 dark:text-gray-300 flex-1 min-w-0 whitespace-nowrap" title={def.hint}>
        {def.label}
      </label>
      <input
        type="text"
        inputMode="decimal"
        data-testid={testId ?? (def.unit === 'percent' ? `rate-field-${def.label}` : `param-${paramKey}`)}
        className={`border rounded p-1 text-sm text-right shrink-0 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 ${
          isMoney ? 'w-24' : 'w-14'
        } ${isOverridden ? 'border-blue-400 dark:border-blue-500' : 'border-gray-300 dark:border-gray-600'}`}
        placeholder={placeholder ?? (inherited !== null ? String(inherited) : (def.placeholder ?? ''))}
        value={text}
        onChange={(e) => handleInput(e.target.value)}
        onBlur={handleBlur}
      />
      {suffix && <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0 w-4">{suffix}</span>}
    </div>
  );
}

function GlobalNumberField({
  id, label, value, onChange, max, suffix = '%', placeholder
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  max?: number;
  suffix?: string | null;
  placeholder?: string;
}) {
  const { text, handleInput, handleBlur } = useNumericTextBuffer(value, onChange, { min: 0, max });
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="mb-1 text-xs leading-tight text-gray-600 dark:text-gray-400 min-h-[2rem] flex items-end">{label}</label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          className="w-full rounded border border-gray-300 dark:border-gray-600 p-2 pr-8 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          placeholder={placeholder}
          value={text}
          onChange={(e) => handleInput(e.target.value)}
          onBlur={handleBlur}
        />
        {suffix && <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 dark:text-gray-500">{suffix}</span>}
      </div>
    </div>
  );
}

function StatChip({ label, longLabel, formula, formulaNote, value, tone = 'neutral', testId }: {
  label: string;
  longLabel: string;
  formula: string;
  formulaNote?: string;
  value: string;
  tone?: StatTone;
  testId?: string;
}) {
  return (
    <div className="relative flex flex-col min-w-0">
      <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500">
        <span className="truncate">{label}</span>
        <BoundedTooltip
          label={`${longLabel} formula`}
          content={(
            <>
              <span className="block font-semibold text-white">{longLabel}</span>
              <span className="mt-1 block rounded bg-white/10 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-gray-100">
                {formula}
              </span>
              {formulaNote && <span className="mt-1.5 block text-gray-300">{formulaNote}</span>}
            </>
          )}
        >
          <button
            type="button"
            aria-label={`How ${longLabel} is calculated`}
            className="shrink-0 rounded-full text-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-1 focus-visible:ring-violet-500 dark:text-gray-500 dark:hover:text-gray-300"
          >
            <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-9a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1Zm0-3.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" clipRule="evenodd" />
            </svg>
          </button>
        </BoundedTooltip>
      </span>
      <span data-testid={testId} className={`text-sm font-semibold tabular-nums truncate ${TONE_CLASSES[tone]}`}>
        {value}
      </span>
    </div>
  );
}

function ReadOnlyRowValue({ value }: { value: string }) {
  return (
    <span className="flex-1 min-w-0 text-sm text-right tabular-nums text-gray-700 dark:text-gray-300 truncate">
      {value}
    </span>
  );
}

/**
 * What to ask for when a mode is missing an input it needs. A rental without rent is not an
 * error and never was -- the card has always said this rather than showing a row of dashes --
 * and the same is true of a flip without an after-repair value.
 */
/**
 * What the worker tells the panel about the undo log: how deep it is and what the top entry
 * was. Deliberately not the inverses themselves -- the worker is the only thing that applies
 * them, for the same reason it is the only thing that writes storedHouses.
 */
export interface UndoSummary {
  depth: number;
  label: string | null;
}

export interface SidecarNotice {
  id: string;
  severity: 'info' | 'warning' | 'error';
  source: 'redfin' | 'zillow' | 'homes';
  propertyID: string | null;
  address: string | null;
  unitGroupId: string | null;
  message: string;
  createdAt: number;
}

interface TransientSidecarNotice {
  id: string;
  source: 'redfin' | 'zillow' | 'homes';
  address: string | null;
  message: string;
}

export function SuccessToast({ notice, onDismiss }: {
  notice: TransientSidecarNotice;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, 1000);
    return () => clearTimeout(timer);
  }, [notice.id, onDismiss]);

  return (
    <div
      role="status"
      data-testid="success-toast"
      className="fixed bottom-3 left-3 right-3 z-[70] flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-950 px-3 py-2 text-sm text-emerald-50 shadow-lg"
    >
      <span aria-hidden="true" className="font-bold">✓</span>
      <span className="min-w-0 flex-1 truncate">
        {notice.message}{notice.address ? ` · ${notice.address}` : ''}
      </span>
    </div>
  );
}

function WebsiteNoticeToast({ notice, onDismiss }: {
  notice: SidecarNotice;
  onDismiss: (id: string) => void;
}) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(notice.id), 2000);
    return () => clearTimeout(timer);
  }, [notice.id, onDismiss]);

  return (
    <div
      role={notice.severity === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start gap-2 rounded-lg border px-3 py-2 text-sm shadow-lg ${
        notice.severity === 'error'
          ? 'border-red-300 bg-red-950 text-red-50'
          : notice.severity === 'warning'
            ? 'border-amber-300 bg-amber-950 text-amber-50'
            : 'border-blue-300 bg-blue-950 text-blue-50'
      }`}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0 font-bold">
        {notice.severity === 'error' ? '!' : 'i'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">
          {SITE_NAMES[notice.source]}{notice.address ? ` · ${notice.address}` : ''}
        </span>
        <span className="mt-0.5 block leading-snug">{notice.message}</span>
      </span>
      <button
        type="button"
        aria-label={`Dismiss ${SITE_NAMES[notice.source]} message`}
        className="shrink-0 rounded p-1 opacity-70 hover:bg-white/10 hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-current"
        onClick={() => onDismiss(notice.id)}
      >
        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
          <path d="M5.3 4.3a1 1 0 0 0-1.4 1.4L8.2 10l-4.3 4.3a1 1 0 1 0 1.4 1.4l4.3-4.3 4.3 4.3a1 1 0 0 0 1.4-1.4L11 10l4.3-4.3a1 1 0 0 0-1.4-1.4L9.6 8.6 5.3 4.3Z" />
        </svg>
      </button>
    </div>
  );
}

export function NoticeCenter({ notices, onDismiss, aboveUndo = false }: {
  notices: SidecarNotice[];
  onDismiss: (id: string) => void;
  aboveUndo?: boolean;
}) {
  if (notices.length === 0) return null;
  return (
    <section
      aria-label="Website messages"
      className={`pointer-events-none fixed left-3 right-3 z-[60] space-y-2 transition-[bottom] ${aboveUndo ? 'bottom-16' : 'bottom-3'}`}
    >
      {notices.slice(-3).reverse().map((notice) => (
        <WebsiteNoticeToast key={notice.id} notice={notice} onDismiss={onDismiss} />
      ))}
    </section>
  );
}

/**
 * Offers to reverse what just happened.
 *
 * A toast rather than only a keybinding because this is a side panel: Cmd+Z is bound too, but
 * nothing about a 320px pane suggests it would work, and deleting a house you spent ten
 * minutes underwriting is the one unrecoverable thing here. It dismisses itself, since an
 * offer that outlives the moment reads as a warning about something still wrong.
 */
export function UndoToast({ message, onUndo, onDismiss }: {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, 4000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  return (
    <div
      data-testid="undo-toast"
      role="status"
      className="fixed bottom-3 left-3 right-3 z-50 flex items-center gap-3 rounded-lg bg-gray-900 px-3 py-2 shadow-lg dark:bg-gray-700"
    >
      <span className="min-w-0 flex-1 truncate text-sm text-gray-100">{message}</span>
      <button
        type="button"
        data-testid="undo-button"
        className="shrink-0 rounded px-2 py-1 text-sm font-medium text-blue-300 hover:text-blue-200"
        onClick={onUndo}
      >
        Undo
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        className="shrink-0 text-gray-400 hover:text-gray-200"
        onClick={onDismiss}
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

/** Toggle ids kept from when these rows were hardcoded, so the card suite still addresses them. */
const TOGGLE_TEST_IDS: Record<string, string> = {
  purchase: 'toggle-purchase',
  rent: 'toggle-income',
  expenses: 'toggle-expenses'
};

const EM_DASH = '\u2014';

const PROMPT_FOR_MISSING: Record<string, string> = {
  monthlyRent: 'Enter expected rent below to see returns',
  arv: 'Enter an after-repair value below to see the numbers'
};

const RENT_SOURCE_LABELS: Record<RentValueSource, string> = {
  unset: 'Rent not set',
  estimate: 'Using captured estimate',
  'comp-average': 'Using comp average',
  manual: 'Manual rent'
};

/** The same thing at tile width, where there is room for two words. */
const SHORT_PROMPT: Record<string, string> = {
  monthlyRent: 'needs rent',
  arv: 'needs ARV'
};

/**
 * Which strategy this card is evaluated under, and what each of the others would say about it.
 *
 * Collapsed to a chip by default. The tiles carry a headline number, which is the real payoff
 * of modes -- "mediocre rental, good flip" without committing to either -- but on a freshly
 * captured board the flip tile has no ARV and no honest way to guess one, so most of them
 * start as a prompt. That is the designed path, not a degenerate state: the CTA is what sends
 * someone to the field that fills the tile in. Fabricating an ARV to avoid a blank would put a
 * confident profit on screen that nobody entered.
 *
 * Collapsed by default for height: this panel is ~320px and the card has fought for every
 * line of it. Previews are computed only while open, so a closed chip costs one analysis.
 */
function ModePicker({ house, globalParams, overrides, onPick }: {
  house: House;
  globalParams: GlobalParameters;
  overrides: ModeOverrides;
  onPick: (mode: ModeId | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const resolved = resolveMode(house.localParams?.mode ?? null, globalParams.mode);

  const previews = useMemo(() => {
    if (!open) return null;
    return MODE_IDS.map((id) => {
      const missing = missingRequirement(id, overrides);
      if (missing) return { id, headline: SHORT_PROMPT[missing] ?? 'needs input', ready: false };

      const result = MODES[id].analyze({
        house: { price: house.price, hoa: house.hoa, sqft: house.sqft },
        overrides,
        globals: globalParams
      });
      if (!result.ok) return { id, headline: '—', ready: false };

      const metric = MODES[id].metrics.find((m) => m.key === MODES[id].defaultMetrics[0]);
      return {
        id,
        headline: metric ? metric.format(result.analysis.detail) : '—',
        tone: metric ? metric.tone(result.analysis.detail) : undefined,
        ready: true
      };
    });
  }, [open, house.price, house.hoa, house.sqft, overrides, globalParams]);

  if (!hasMultipleModes) return null;

  return (
    <div>
      <button
        type="button"
        data-testid="mode-chip"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-gray-300 px-2 py-0.5 text-xs text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
        onClick={() => setOpen(!open)}
      >
        <span
          title={resolved.overridden ? 'Chosen for this house' : 'Inherited from global defaults'}
          className={`h-1.5 w-1.5 rounded-full ${resolved.overridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        />
        {MODES[resolved.value].label}
        <span className="text-gray-400">{open ? '▴' : '▾'}</span>
      </button>

      {open && previews && (
        <div className="mt-2">
          <div className="grid grid-cols-3 gap-1.5">
            {previews.map((preview) => {
              const selected = preview.id === resolved.value;
              return (
                <button
                  key={preview.id}
                  type="button"
                  data-testid={`mode-tile-${preview.id}`}
                  aria-pressed={selected}
                  className={`rounded border p-1.5 text-left transition-colors ${
                    selected
                      ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950'
                      : 'border-gray-300 bg-white hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700'
                  }`}
                  onClick={() => { onPick(preview.id); setOpen(false); }}
                >
                  <span className="block truncate text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    {MODES[preview.id].label}
                  </span>
                  <span className={`block truncate text-sm font-semibold tabular-nums ${
                    preview.ready && preview.tone ? TONE_CLASSES[preview.tone] : 'text-gray-400 dark:text-gray-500'
                  }`}>
                    {preview.headline}
                  </span>
                </button>
              );
            })}
          </div>
          {resolved.overridden && (
            <button
              type="button"
              data-testid="mode-reset"
              className="mt-1.5 text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400"
              onClick={() => { onPick(null); setOpen(false); }}
            >
              Reset to inherited
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The list beneath a comp dot track: a suggested statistic, a one-click way to adopt it,
 * and one row per comp that can be selected as the exact value. Separate link and remove
 * controls keep navigation/removal distinct from selection. Rent comps use the arithmetic
 * average; sale comps retain their median. See docs/comp-workflow.md §4.
 */
function CompSummary({ comps, onPick, onRemove, defaultStatistic = 'median' }: {
  comps: Comp[];
  onPick: (amount: number) => void;
  onRemove: (comp: Comp) => void;
  defaultStatistic?: 'average' | 'median';
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (comps.length === 0) return null;

  const amounts = [...comps.map((c) => c.amount)].sort((a, b) => a - b);
  const mid = Math.floor(amounts.length / 2);
  const median = amounts.length % 2 === 1 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
  const average = averageRent(amounts) ?? 0;
  const suggested = defaultStatistic === 'average' ? average : Math.round(median);
  // High to low: the number someone's about to click a dot for is usually the one
  // they're eyeballing against the top of the list, not buried under the cheapest unit.
  const sorted = [...comps].sort((a, b) => b.amount - a.amount);

  return (
    <div className="mt-1 space-y-1.5" data-testid="comp-list">
      <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          className="flex min-w-0 items-center gap-1 rounded py-0.5 hover:text-gray-700 dark:hover:text-gray-200"
          onClick={() => setExpanded((current) => !current)}
        >
          <svg
            aria-hidden="true"
            className={`h-3 w-3 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path fillRule="evenodd" d="M7.21 4.23a.75.75 0 0 1 1.06-.02l5.25 5a.75.75 0 0 1 0 1.08l-5.25 5a.75.75 0 1 1-1.04-1.08L11.91 9.75 7.23 5.29a.75.75 0 0 1-.02-1.06Z" clipRule="evenodd" />
          </svg>
          <span>{comps.length} comp{comps.length === 1 ? '' : 's'} · {defaultStatistic} ${suggested.toLocaleString()}</span>
        </button>
        <button
          type="button"
          className="shrink-0 text-blue-600 hover:underline dark:text-blue-400"
          onClick={() => onPick(suggested)}
        >
          Use {defaultStatistic}
        </button>
      </div>
      {expanded && (
        <div id={listId} className="space-y-1" data-testid="comp-list-rows">
          {sorted.map((comp) => (
            <div key={compKey(comp)} className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1 py-1 text-left text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                aria-label={`Use comp ${comp.address} at $${comp.amount.toLocaleString()}${comp.kind === 'rent' ? ' per month' : ''}`}
                title={comp.kind === 'rent' ? 'Use this comp as the selected rent' : 'Use this comp as the selected value'}
                onClick={() => onPick(comp.amount)}
              >
                <span className="truncate text-purple-600 dark:text-purple-400">{comp.address}</span>
                <span className="shrink-0 tabular-nums">
                  ${comp.amount.toLocaleString()}{comp.kind === 'rent' ? '/mo' : ''}
                  {comp.amountLabel === 'list' ? ' (active list)' : ''}
                  {comp.amountLabel === 'last-list' ? ' (last list)' : ''}
                  {comp.amountLabel === 'sold' ? ' (sold)' : ''}
                </span>
              </button>
              <div className="flex shrink-0 items-center">
                {compListingLinks(comp).map((link: NonNullable<Comp['listingLinks']>[number]) => (
                  <a
                    key={`${link.source}:${link.url}`}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open comp listing ${comp.address} on ${SITE_NAMES[link.source]}`}
                    title={`Open on ${SITE_NAMES[link.source]}`}
                    className="inline-flex items-center gap-0.5 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200"
                  >
                    <span className="text-[9px] font-semibold uppercase">{link.source[0]}</span>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                ))}
              </div>
              <button
                type="button"
                aria-label={`Remove comp ${comp.address}`}
                title="Remove comp"
                className="shrink-0 rounded p-1 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                onClick={() => onRemove(comp)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Source picker for a comp hunt. Sessions are attached to the subject house, not the
 * search provider, so any supported site can contribute comps to the same card. */
function CompSearchLinks({ kind, subjectSource, onStart, contextLabel, testIdSuffix = '' }: {
  kind: 'rent' | 'sold';
  subjectSource: CompSearchSource;
  onStart: (source: CompSearchSource) => void;
  contextLabel?: string;
  testIdSuffix?: string;
}) {
  const label = kind === 'rent' ? 'rent' : 'sale';
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" aria-label={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on a site`}>
      {COMP_SEARCH_SOURCES.map((source) => (
        <button
          key={source.id}
          type="button"
          title={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on ${source.label}`}
          aria-label={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on ${source.label}`}
          data-testid={`find-${label}-comps-${source.id}${testIdSuffix}`}
          className={`${source.className} hover:underline ${source.id === subjectSource ? 'font-semibold underline underline-offset-2' : ''}`}
          onClick={() => onStart(source.id)}
        >
          {source.label}
        </button>
      ))}
    </div>
  );
}

export function HouseCard({ house, globalParams, onRemoved, onModeChanged, onShowOnMap, onMapHighlight, mapVisible, highlighted }: {
  house: House,
  globalParams: GlobalParameters,
  onRemoved?: (address: string) => void,
  onModeChanged?: (label: string) => void,
  onShowOnMap?: (house: House) => void,
  onMapHighlight?: (key: string | null) => void,
  mapVisible?: boolean,
  highlighted?: boolean
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const mapLocationAvailable = houseHasMapCoordinates(house);
  useEffect(() => {
    if (highlighted) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);

  const [openSection, setOpenSection] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [predictedRent, setPredictedRent] = useState<RentEstimate | null>(house.rentEstimate ?? null);
  const [unitRent, setUnitRent] = useState<UnitRentConfig | null>(house.localParams?.unitRent ?? null);
  const [editingUnitMix, setEditingUnitMix] = useState(false);
  const [metricEditorOpen, setMetricEditorOpen] = useState(false);
  const [localCardMetrics, setLocalCardMetrics] = useState<Partial<Record<ModeId, MetricKey[]>>>(
    house.localParams?.cardMetrics ?? {}
  );
  const [localDownPaymentMode, setLocalDownPaymentMode] = useState<DownPaymentMode | null>(
    house.localParams?.downPaymentMode
      ?? (typeof house.localParams?.percentDown === 'number' ? 'percent' : null)
  );
  const [localDownPaymentDollars, setLocalDownPaymentDollars] = useState<number | null>(
    house.localParams?.downPaymentDollars ?? null
  );
  const [rentValueSource, setRentValueSource] = useState<RentValueSource>(() =>
    migrateRentValueSource(house.localParams?.sliderValue, house.localParams?.rentValueSource)
  );
  const rentValueSourceRef = useRef(rentValueSource);
  const rentValueSourcePersistedRef = useRef(house.localParams?.rentValueSource !== undefined);
  const adoptedUnitRentRev = useRef(house.rev ?? 0);

  const { params, setParam, setParamLocally, setExtraLocalParam, commit } = useHouseParams(house);
  const at = (key: ParamKey) => params[key] ?? null;
  const unitRentEnabled = Boolean(unitRent?.enabled && unitRent.groups.length > 0);
  const sliderValue = unitRentEnabled ? grossUnitRent(unitRent?.groups ?? []) : at('monthlyRent') ?? 0;
  const localPrice = at('price');

  const setPropertyRent = useCallback((
    value: number | null,
    source: RentValueSource,
    commitNow = source !== 'manual'
  ) => {
    setParam('monthlyRent', value ?? 0);
    const sourceChanged = rentValueSourceRef.current !== source;
    rentValueSourceRef.current = source;
    setRentValueSource(source);
    if (source !== 'manual' || sourceChanged || !rentValueSourcePersistedRef.current) {
      rentValueSourcePersistedRef.current = true;
      setExtraLocalParam('rentValueSource', source);
    }
    if (commitNow) void commit();
  }, [commit, setExtraLocalParam, setParam]);

  // Comp writes intentionally do not bump `rev`; ignoring same-revision prop refreshes keeps
  // a comp captured in another tab from replacing a per-unit rent being typed in this one.
  useEffect(() => {
    const incomingRev = house.rev ?? 0;
    if (incomingRev <= adoptedUnitRentRev.current) return;
    adoptedUnitRentRev.current = incomingRev;
    if (house.lastWriter === 'unit-rents') return;
    setUnitRent(house.localParams?.unitRent ?? null);
  }, [house]);

  useEffect(() => {
    const incoming = migrateRentValueSource(
      house.localParams?.sliderValue,
      house.localParams?.rentValueSource
    );
    rentValueSourceRef.current = incoming;
    rentValueSourcePersistedRef.current = house.localParams?.rentValueSource !== undefined;
    setRentValueSource(incoming);
  }, [house.rev, house.localParams?.rentValueSource, house.localParams?.sliderValue]);

  useEffect(() => {
    setLocalCardMetrics(house.localParams?.cardMetrics ?? {});
  }, [house.rev, house.localParams?.cardMetrics]);

  useEffect(() => {
    setLocalDownPaymentMode(house.localParams?.downPaymentMode
      ?? (typeof house.localParams?.percentDown === 'number' ? 'percent' : null));
    setLocalDownPaymentDollars(house.localParams?.downPaymentDollars ?? null);
  }, [house.rev, house.localParams?.downPaymentMode, house.localParams?.downPaymentDollars, house.localParams?.percentDown]);

  const dollarFormat = (v: number) => `$${v.toLocaleString()}`;
  const downPaymentDollarBuffer = useNumericTextBuffer(
    localDownPaymentDollars,
    (value) => {
      setLocalDownPaymentDollars(value);
      setExtraLocalParam('downPaymentDollars', value);
    },
    { min: 0, max: localPrice ?? parseMoney(house.price) ?? undefined, format: dollarFormat, onCommit: commit }
  );
  const rentBuffer = useNumericTextBuffer(
    sliderValue === 0 ? null : sliderValue,
    (value) => setPropertyRent(value, 'manual'),
    { min: 0, format: dollarFormat, onCommit: commit }
  );

  const DropdownArrow = ({ isOpen }: { isOpen: boolean }) => (
    <svg 
      className={`w-6 h-6 transform transition-transform duration-200 ${isOpen ? 'rotate-180' : ''} text-black dark:text-gray-200`}
      fill="none" 
      stroke="currentColor" 
      viewBox="0 0 24 24"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );

  useEffect(() => {
    setPredictedRent(house.rentEstimate ?? null);
  }, [house.rentEstimate]);

  const mode = resolveMode(house.localParams?.mode ?? null, globalParams.mode).value;

  const overrides: ModeOverrides = {
    ...params,
    monthlyRent: sliderValue,
    downPaymentMode: localDownPaymentMode,
    downPaymentDollars: localDownPaymentDollars
  };

  const result = useMemo(
    () => MODES[mode].analyze({
      house: {
        price: house.price,
        hoa: house.hoa,
        sqft: house.sqft,
        annualPropertyTax: house.details?.tax?.annualAmount ?? null
      },
      overrides,
      globals: globalParams
    }),
    [house.price, house.hoa, house.sqft, house.details?.tax?.annualAmount, overrides, globalParams, mode]
  );

  const analysis = result.ok ? result.analysis.detail : null;
  const rental = result.ok && result.analysis.mode === 'rental' ? result.analysis.detail : null;
  const operating: OperatingBreakdown | null = result.ok
    && (result.analysis.mode === 'rental' || result.analysis.mode === 'brrrr')
    ? result.analysis.detail
    : null;
  const financing = !result.ok ? null
    : result.analysis.mode === 'rental' ? {
      costs: [
        { label: 'Mortgage P&I', value: result.analysis.detail.monthlyPrincipalAndInterest },
        ...(result.analysis.detail.pmi > 0
          ? [{ label: 'PMI (down payment < 20%)', value: result.analysis.detail.pmi }] : [])
      ],
      headline: { label: 'Monthly Cash Flow', value: result.analysis.detail.monthlyCashFlow },
      returns: [
        { label: 'DSCR', text: result.analysis.detail.dscr !== null ? `${result.analysis.detail.dscr.toFixed(2)}x` : EM_DASH },
        { label: 'Cash-on-Cash', text: formatPercent(result.analysis.detail.cashOnCashReturn) },
        { label: 'Total return incl. equity paydown', text: formatPercent(result.analysis.detail.totalReturnWithEquity) }
      ]
    }
      : result.analysis.mode === 'brrrr' ? {
        costs: [{ label: 'Refinanced loan payment', value: result.analysis.detail.postRefiPayment }],
        headline: { label: 'Cash flow after refinance', value: result.analysis.detail.postRefiCashFlow },
        returns: [
          { label: 'DSCR', text: result.analysis.detail.refiDscr !== null ? `${result.analysis.detail.refiDscr.toFixed(2)}x` : EM_DASH },
          {
            label: 'Return on cash left in',
            text: result.analysis.detail.postRefiCoC === null
              ? (result.analysis.detail.cashLeftInDeal <= 0 ? 'All capital returned' : EM_DASH)
              : formatPercent(result.analysis.detail.postRefiCoC)
          },
          {
            label: 'Cash left in the deal',
            text: result.analysis.detail.cashLeftInDeal <= 0
              ? '$0' : `$${formatMoney(result.analysis.detail.cashLeftInDeal)}`
          }
        ]
      }
        : null;
  const summary = result.ok
    ? {
      ...result.analysis.summary,
      label: result.analysis.mode === 'brrrr' ? 'Cash left in the deal' : 'Total cash invested'
    }
    : null;
  const analysisReason = result.ok ? null : result.reason;
  const missing = missingRequirement(mode, overrides);
  const resolvedDownPaymentMode = localDownPaymentMode ?? globalParams.downPaymentMode;
  const downPaymentIsOverridden = localDownPaymentMode !== null
    || (resolvedDownPaymentMode === 'dollars'
      ? localDownPaymentDollars !== null
      : at('percentDown') !== null);

  const changeDownPaymentMode = (next: DownPaymentMode) => {
    if (next === resolvedDownPaymentMode) return;
    const price = analysis?.params.price ?? localPrice ?? parseMoney(house.price) ?? 0;
    const currentAmount = analysis?.params.downPayment ?? (resolvedDownPaymentMode === 'dollars'
      ? (localDownPaymentDollars ?? globalParams.downPaymentDollars)
      : price * (at('percentDown') ?? globalParams.percentDown) / 100);

    setLocalDownPaymentMode(next);
    setExtraLocalParam('downPaymentMode', next);
    if (next === 'dollars') {
      const dollars = Math.min(Math.max(currentAmount, 0), price || currentAmount);
      setLocalDownPaymentDollars(dollars);
      setExtraLocalParam('downPaymentDollars', dollars);
    } else {
      setParam('percentDown', price > 0 ? Math.min((currentAmount / price) * 100, 100) : 0);
    }
    void commit();
  };

  const resetDownPayment = () => {
    setLocalDownPaymentMode(null);
    setLocalDownPaymentDollars(null);
    setExtraLocalParam('downPaymentMode', null);
    setExtraLocalParam('downPaymentDollars', null);
    setParam('percentDown', null);
    void commit();
  };

  const pickMode = async (next: ModeId | null) => {
    await commit();
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'updateLocalParams',
        propertyID: house.propertyID,
        source: house.source,
        writer: 'mode-picker',
        localParams: { mode: next }
      });
      if (response && response.ok === false) {
        console.error('Could not change strategy:', response.reason);
      } else {
        onModeChanged?.(MODES[resolveMode(next, globalParams.mode).value].label);
      }
    } catch (error) {
      console.error('Error changing strategy:', error);
    }
  };
  const globalCardMetrics = useMemo(() => cardMetricsFor(globalParams, mode), [globalParams, mode]);
  const customCardMetrics = localCardMetrics[mode];
  const cardMetrics = useMemo(() => customCardMetrics
    ? resolveCardMetrics(
      customCardMetrics,
      MODES[mode].metrics.map((metric) => metric.key),
      globalCardMetrics
    )
    : globalCardMetrics, [customCardMetrics, globalCardMetrics, mode]);
  const hasCustomCardMetrics = Array.isArray(customCardMetrics);

  const persistCardMetrics = async (next: Partial<Record<ModeId, MetricKey[]>>) => {
    const previous = localCardMetrics;
    setLocalCardMetrics(next);
    await commit();
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'updateLocalParams',
        propertyID: house.propertyID,
        source: house.source,
        writer: 'card-metrics',
        localParams: { cardMetrics: next }
      });
      if (response && response.ok === false) {
        setLocalCardMetrics(previous);
        console.error('Could not save card metrics:', response.reason);
      }
    } catch (error) {
      setLocalCardMetrics(previous);
      console.error('Error saving card metrics:', error);
    }
  };
  const metricDefs = useMemo(() => {
    const byKey = new Map(MODES[mode].metrics.map((metric) => [metric.key, metric]));
    return cardMetrics.map((key) => byKey.get(key)!).filter(Boolean);
  }, [cardMetrics, mode]);
  const primaryMetric = metricDefs[0];
  const primaryTone: StatTone = analysis !== null && missing === null && primaryMetric
    ? primaryMetric.tone(analysis)
    : 'neutral';
  const primaryToneDotClasses: Record<StatTone, string> = {
    good: 'bg-emerald-500',
    warn: 'bg-amber-400',
    bad: 'bg-red-500',
    neutral: 'bg-gray-300 dark:bg-gray-600'
  };
  const primaryMetricStatus = primaryTone === 'neutral'
    ? 'Primary metric is not ready'
    : `${primaryMetric?.longLabel ?? 'Primary metric'} is ${primaryTone}`;

  const dedupedComps = useMemo(() => mergeDuplicateComps(house.comps ?? []) as Comp[], [house.comps]);
  const rentComps = useMemo(
    () => dedupedComps.filter((c) => c.kind === 'rent' && !c.unitGroupId),
    [dedupedComps]
  );
  useEffect(() => {
    if (unitRentEnabled) return;
    const resolved = resolveRentValue({
      value: params.monthlyRent,
      source: rentValueSourceRef.current,
      compAmounts: rentComps.map((comp) => comp.amount),
      estimate: predictedRent?.mid
    });
    if (resolved.value === (Number(params.monthlyRent) || 0)
      && resolved.source === rentValueSourceRef.current) return;
    setPropertyRent(resolved.value, resolved.source);
  }, [params.monthlyRent, predictedRent?.mid, rentComps, setPropertyRent, unitRentEnabled]);
  const soldComps = useMemo(() => dedupedComps.filter((c) => c.kind === 'sold'), [dedupedComps]);
  const soldBounds = useMemo(() => evidenceRangeBounds(
    [Number(params.arv) || 0, ...soldComps.map((comp) => comp.amount)],
    { increment: 5000, fallbackMax: 500000 }
  ), [params.arv, soldComps]);

  const findCompsForHouse = async (
    kind: 'rent' | 'sold',
    searchSource: CompSearchSource = house.source ?? 'redfin',
    unitGroupId?: string
  ) => {
    const response = await chrome.runtime.sendMessage({
      action: 'startCompSession', targetKey: houseKey(house), kind, searchSource, unitGroupId
    });
    if (response && response.ok === false) {
      console.error('Could not start comp session:', response.reason);
    }
  };

  const removeComp = (comp: Comp) => {
    const matchingKeys = (house.comps ?? [])
      .filter((candidate) => compKey(candidate) === compKey(comp) || samePhysicalComp(candidate, comp))
      .map(compKey);
    chrome.runtime.sendMessage({
      action: 'removeComp',
      targetKey: houseKey(house),
      compKeys: matchingKeys.length > 0 ? matchingKeys : [compKey(comp)]
    });
  };

  const persistUnitRent = useCallback(async (next: UnitRentConfig, closeEditor = true) => {
    const previous = unitRent;
    const nextRent = next.enabled
      ? grossUnitRent(next.groups)
      : Number(next.singleRent ?? params.monthlyRent) || 0;
    // The unit-rents message below owns both fields atomically. Scheduling a separate
    // card-parameter write here lets its earlier storage echo temporarily restore the
    // still-enabled unit config, making Single Rent appear to require two clicks.
    if (!next.enabled) setParamLocally('monthlyRent', nextRent);
    setUnitRent(next);
    if (closeEditor) setEditingUnitMix(false);
    await commit();
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'updateLocalParams',
        propertyID: house.propertyID,
        source: house.source,
        writer: 'unit-rents',
        localParams: { unitRent: next, sliderValue: nextRent }
      });
      if (response && response.ok === false) {
        setUnitRent(previous);
        console.error('Could not save unit rents:', response.reason);
      }
    } catch (error) {
      setUnitRent(previous);
      console.error('Error saving unit rents:', error);
    }
  }, [commit, house.propertyID, house.source, params.monthlyRent, setParamLocally, unitRent]);

  const updateUnitGroupRent = (groupId: string, monthlyRent: number) => {
    if (!unitRent) return;
    const next = {
      ...unitRent,
      groups: unitRent.groups.map((group) => group.id === groupId
        ? { ...group, monthlyRent, rentValueSource: 'manual' as const }
        : group)
    };
    void persistUnitRent(next, false);
  };

  useEffect(() => {
    if (!unitRentEnabled || !unitRent) return;
    let changed = false;
    const groups = unitRent.groups.map((group) => {
      const source = migrateRentValueSource(group.monthlyRent, group.rentValueSource);
      const compAmounts = (house.comps ?? [])
        .filter((comp) => comp.kind === 'rent' && comp.unitGroupId === group.id)
        .map((comp) => comp.amount);
      const resolved = resolveRentValue({
        value: group.monthlyRent,
        source,
        compAmounts
      });
      const monthlyRent = resolved.source === 'unset' ? null : resolved.value;
      if (monthlyRent === group.monthlyRent && resolved.source === group.rentValueSource) return group;
      changed = true;
      return { ...group, monthlyRent, rentValueSource: resolved.source };
    });
    if (changed) void persistUnitRent({ ...unitRent, groups }, false);
  }, [house.comps, persistUnitRent, unitRent, unitRentEnabled]);

  const switchRentMode = (mode: 'single' | 'multi') => {
    if (mode === 'single') {
      // Multi-rent can be selected before a configuration exists, which opens a local
      // draft. Returning to Single Rent should simply discard that unsaved draft; there
      // is nothing to disable or persist yet. Requiring Save first traps the user in a
      // workflow they already decided does not apply to this property.
      if (!unitRentEnabled) {
        setEditingUnitMix(false);
        return;
      }
      if (unitRent) void persistUnitRent({ ...unitRent, enabled: false });
      return;
    }

    if (unitRent?.groups.length && validateUnitMix(unitRent.groups, house.beds, house.baths).ready) {
      void persistUnitRent({
        ...unitRent,
        enabled: true,
        singleRent: Number(at('monthlyRent')) || 0
      });
    } else {
      setEditingUnitMix(true);
    }
  };

  const rentModeSelector = () => {
    const showingMultiRent = unitRentEnabled || editingUnitMix;
    const savedLayouts = unitRent?.groups.length ?? 0;
    return (
      <div className="space-y-1.5" data-testid="rent-mode-selector">
        <div className="grid grid-cols-2 rounded-md bg-gray-100 p-0.5 dark:bg-gray-800" role="group" aria-label="Rent calculation mode">
          <button
            type="button"
            data-testid="rent-mode-single"
            aria-pressed={!showingMultiRent}
            className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${!showingMultiRent
              ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-700 dark:text-gray-100'
              : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
            onClick={() => switchRentMode('single')}
          >
            Single rent
          </button>
          <button
            type="button"
            data-testid="rent-mode-multi"
            aria-pressed={showingMultiRent}
            className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${showingMultiRent
              ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-700 dark:text-gray-100'
              : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
            onClick={() => switchRentMode('multi')}
          >
            Multi-rent
          </button>
        </div>
        <p className="text-[11px] leading-snug text-gray-400 dark:text-gray-500">
          Switching keeps both rent setups{savedLayouts > 0 ? ` · ${savedLayouts} saved ${savedLayouts === 1 ? 'layout' : 'layouts'}` : ''}.
        </p>
      </div>
    );
  };

  const unitRentBounds = (group: RentUnitGroup, comps: Comp[]) => {
    return rentRangeBounds([
      group.monthlyRent,
      ...comps.map((comp) => comp.amount)
    ]);
  };

  const getRentBounds = () => rentRangeBounds([
    sliderValue,
    predictedRent?.min,
    predictedRent?.iqrlow,
    predictedRent?.mid,
    predictedRent?.iqrhigh,
    predictedRent?.max,
    ...rentComps.map((comp) => comp.amount)
  ]);

  /** The collapsed row's right-hand figure. */
  const sectionSummary = (id: string): string => {
    if (id === 'purchase') {
      return localPrice ? `$${localPrice.toLocaleString()}` : displayPrice(house.price);
    }
    // Everything the property costs a month, including debt service -- the same figure for a
    // rental and a stabilized BRRRR, assembled from parts each one names differently.
    if (id === 'expenses' || id === 'operating') {
      if (!operating || !financing) return EM_DASH;
      const debt = financing.costs.reduce((total, line) => total + line.value, 0);
      return `$${formatMoney(operating.totalOperatingExpenses + debt)}`;
    }
    return EM_DASH;
  };

  /**
   * A section's expanded body. Sections with a bespoke detail keep their hand-written layout,
   * because interleaving a computed line with the rate that drives it is the whole point of
   * the expense waterfall and a generic field list cannot express it. Everything else renders
   * from the registry, which is what makes a new mode's inputs free.
   */
  const renderSection = (section: SectionDef) => {
    if (section.detail === 'rentChart') return renderDropdownContent('rent');
    if (section.detail === 'expenseWaterfall') return renderDropdownContent('expenses');
    if (section.id === 'purchase') return renderDropdownContent('purchase');

    return (
      <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-3">
        {section.params.map((key) => (
          <ParamField
            key={key}
            paramKey={key}
            value={at(key)}
            globals={globalParams}
            onChange={(v) => setParam(key, v)}
            onCommit={commit}
          />
        ))}
        {/* Every mode with an ARV field (flip's resale, BRRRR's refinance) gets sold
            comps here -- there's no bespoke detail for either section, so this rides
            the generic branch rather than adding a third renderDropdownContent type. */}
        {section.params.includes('arv') && (
          <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Sale comps
              </span>
              <CompSearchLinks kind="sold" subjectSource={house.source ?? 'redfin'} onStart={(source) => findCompsForHouse('sold', source)} />
            </div>
            {soldComps.length > 0 && (
              <RentRangeControl
                value={Number(at('arv')) || null}
                comps={soldComps}
                bounds={soldBounds}
                valueKind="sale"
                onChange={(amount) => { setParam('arv', amount); commit(); }}
              />
            )}
            <CompSummary
              comps={soldComps}
              onPick={(amount) => { setParam('arv', amount); commit(); }}
              onRemove={removeComp}
            />
          </div>
        )}
      </div>
    );
  };

  const renderDropdownContent = (type: 'rent' | 'expenses' | 'purchase') => {
    
    if (type === 'rent') {
      if (editingUnitMix) {
        return (
          <div className="mt-4 space-y-4 border-l-2 border-gray-200 py-1 pl-4 dark:border-gray-600">
            {rentModeSelector()}
            <UnitMixEditor
              initial={unitRent?.groups ?? []}
              listingBeds={house.beds}
              listingBaths={house.baths}
              currentRent={Number(sliderValue) || 0}
              onCancel={() => setEditingUnitMix(false)}
              onSave={(groups) => { void persistUnitRent({
                enabled: true,
                groups,
                singleRent: (unitRent?.singleRent ?? Number(at('monthlyRent'))) || 0
              }); }}
            />
          </div>
        );
      }

      if (unitRentEnabled && unitRent) {
        const validation = validateUnitMix(unitRent.groups, house.beds, house.baths);
        return (
          <div className="mt-4 space-y-4 border-l-2 border-gray-200 py-1 pl-4 dark:border-gray-600" data-testid="unit-rent-groups">
            {rentModeSelector()}
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Unit rents</p>
                <p className={`mt-0.5 text-xs ${validation.beds.matches && validation.baths.matches
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-300'}`}>
                  {validation.beds.matches && validation.baths.matches ? '✓ ' : '⚠ Listing totals differ · '}
                  {validation.beds.actual} of {validation.beds.expected ?? '?'} beds · {validation.baths.actual} of {validation.baths.expected ?? '?'} baths
                </p>
              </div>
              <button
                type="button"
                data-testid="edit-unit-mix"
                className="shrink-0 text-xs text-blue-600 hover:underline dark:text-blue-400"
                onClick={() => setEditingUnitMix(true)}
              >
                Edit units
              </button>
            </div>

            {unitRent.groups.map((group, index) => {
              const groupLabel = rentUnitGroupLabel(group, index);
              const groupComps = (house.comps ?? []).filter((comp) =>
                comp.kind === 'rent' && comp.unitGroupId === group.id
              );
              const bounds = unitRentBounds(group, groupComps);
              return (
                <section key={group.id} className="space-y-2 border-t border-gray-200 pt-3 first:border-t-0 first:pt-0 dark:border-gray-700" data-testid={`unit-rent-group-${group.id}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-700 dark:text-gray-200">{groupLabel}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        {group.quantity} × {group.beds} bd / {group.baths} ba · {RENT_SOURCE_LABELS[
                          migrateRentValueSource(group.monthlyRent, group.rentValueSource)
                        ]}
                      </p>
                    </div>
                    <label className="flex shrink-0 items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                      $<input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="25"
                        aria-label={`${groupLabel} rent per unit`}
                        data-testid={`unit-rent-field-${group.id}`}
                        className="w-20 rounded border border-gray-300 bg-white p-1 text-right text-sm tabular-nums text-gray-700 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300"
                        value={group.monthlyRent ?? ''}
                        placeholder="Rent"
                        onChange={(event) => {
                          const parsed = event.target.value === '' ? null : Number(event.target.value);
                          const monthlyRent = parsed === null || !Number.isFinite(parsed) ? null : Math.max(0, parsed);
                          setUnitRent((current) => current ? {
                            ...current,
                            groups: current.groups.map((candidate) => candidate.id === group.id
                              ? { ...candidate, monthlyRent, rentValueSource: 'manual' }
                              : candidate)
                          } : current);
                        }}
                        onBlur={() => {
                          if (unitRent) void persistUnitRent(unitRent, false);
                        }}
                      />/mo
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-gray-400 dark:text-gray-500">Find comps</span>
                    <CompSearchLinks
                      kind="rent"
                      subjectSource={house.source ?? 'redfin'}
                      contextLabel={groupLabel}
                      testIdSuffix={`-${group.id}`}
                      onStart={(source) => findCompsForHouse('rent', source, group.id)}
                    />
                  </div>
                  <RentRangeControl
                    value={group.monthlyRent}
                    comps={groupComps}
                    bounds={bounds}
                    ariaLabel={`${groupLabel} selected rent per unit`}
                    onChange={(amount) => updateUnitGroupRent(group.id, amount)}
                  />
                  <CompSummary
                    comps={groupComps}
                    onPick={(amount) => updateUnitGroupRent(group.id, amount)}
                    onRemove={removeComp}
                    defaultStatistic="average"
                  />
                </section>
              );
            })}

            <div className="border-t border-gray-200 pt-3 dark:border-gray-700">
              <div>
                <p className="text-xs text-gray-400 dark:text-gray-500">Gross monthly rent</p>
                <p className="text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-100" data-testid="gross-unit-rent">
                  ${grossUnitRent(unitRent.groups).toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        );
      }

      // Validate and normalize rent values to ensure they make logical sense
      const rawValues = {
        min: Number(predictedRent?.min) || 0,
        max: Number(predictedRent?.max) || 0,
        mid: Number(predictedRent?.mid) || 0,
        iqrlow: Number(predictedRent?.iqrlow) || 0,
        iqrhigh: Number(predictedRent?.iqrhigh) || 0
      };


      // Monthly rent needed to break even (cash flow = 0)
      const profitabilityRent = rental?.breakEvenRent ?? null;

      // Evidence-fit bounds shared by the slider and optional distribution chart.
      const chartBounds = getRentBounds();
      const clampToBounds = (value: number) => Math.min(chartBounds.max, Math.max(chartBounds.min, value));
      const clampedValues = {
        min: clampToBounds(rawValues.min),
        max: clampToBounds(rawValues.max),
        mid: clampToBounds(rawValues.mid),
        iqrlow: clampToBounds(rawValues.iqrlow),
        iqrhigh: clampToBounds(rawValues.iqrhigh),
        profitability: profitabilityRent !== null ? clampToBounds(profitabilityRent) : null
      };
      const chartTicks = Array.from(new Set([
        chartBounds.min,
        clampedValues.min,
        clampedValues.iqrlow,
        clampedValues.mid,
        clampedValues.iqrhigh,
        clampedValues.max,
        chartBounds.max
      ])).sort((a, b) => a - b);
      return (
        <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 relative pt-6 pb-2">
          <div className="mb-7 space-y-1.5">
            {rentModeSelector()}
            <p className="text-[11px] text-gray-400 dark:text-gray-500" data-testid="rent-value-source">
              {RENT_SOURCE_LABELS[rentValueSource]}
            </p>
          </div>
          {/* TODO(rent-model): rentError was surfaced here; see the note on the card body. */}
          {/* Container for both slider and chart with relative width */}
          <div className="w-full max-w-[600px]"> {/* Wider container that can grow */}
            <div className="mb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  Rent comps
                </span>
                <CompSearchLinks kind="rent" subjectSource={house.source ?? 'redfin'} onStart={(source) => findCompsForHouse('rent', source)} />
              </div>
              <RentRangeControl
                value={Number(sliderValue) || null}
                comps={rentComps}
                bounds={chartBounds}
                onChange={(amount) => setPropertyRent(amount, 'manual')}
              />
              <CompSummary
                comps={rentComps}
                onPick={(amount) => setPropertyRent(amount, 'manual', true)}
                onRemove={removeComp}
                defaultStatistic="average"
              />
            </div>

            {/*
              Lazy-loaded: recharts is ~550 kB and this chart is only drawn when there is a
              real predicted distribution to draw -- which, with the rent service removed for
              the store release, is currently never. Importing it eagerly put that parse cost
              on every panel open; lazily, the chunk is built but never fetched. The fallback
              reserves the chart's height so expanding the dropdown doesn't jump.

              Kept wired rather than deleted: when the authenticated service lands it only has
              to write house.rentEstimate and this lights up unchanged.
            */}
            {predictedRent && (
              <Suspense fallback={<div className="w-full h-[120px]" aria-hidden="true" />}>
                <RentChart
                  chartBounds={chartBounds}
                  clampedValues={clampedValues}
                  chartTicks={chartTicks}
                  sliderValue={Number(sliderValue) || 0}
                />
              </Suspense>
            )}
          </div>
        </div>
      );
    }

    if (type === 'expenses') {
      if (!operating || !financing) {
        return (
          <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600">
            <p className="text-sm text-amber-700 dark:text-amber-300">{analysisReason}</p>
          </div>
        );
      }

      const Line = ({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) => (
        <div className="flex items-center justify-between gap-3">
          <span className={`text-sm ${muted ? 'text-gray-500 dark:text-gray-400' : 'text-gray-600 dark:text-gray-300'}`}>{label}</span>
          <span className={`text-sm tabular-nums shrink-0 ${muted ? 'text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-200'}`}>{value}</span>
        </div>
      );

      return (
        <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-5">
          <div className="space-y-1.5">
            <Line label="Gross Rent" value={`$${formatMoney(operating.grossMonthlyRent)}`} />
            <Line label="Vacancy Loss" value={`-$${formatMoney(operating.vacancyLoss)}`} muted />
            <ParamField paramKey="vacancyRate" value={at('vacancyRate')} globals={globalParams}
              onChange={(v) => setParam('vacancyRate', v)} onCommit={commit} />
            <div className="flex items-center justify-between gap-3 pt-1 border-t border-gray-200 dark:border-gray-700">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Effective income</span>
              <span className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-200 shrink-0">${formatMoney(operating.effectiveMonthlyIncome)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Operating expenses</span>
            <Line label="Property Tax" value={`$${formatMoney(operating.propertyTax)}`} />
            <ParamField paramKey="propertyTaxRate" value={at('propertyTaxRate')} globals={globalParams}
              onChange={(v) => setParam('propertyTaxRate', v)} onCommit={commit} />
            <Line label="Insurance" value={`$${formatMoney(operating.insurance)}`} />
            <ParamField paramKey="insuranceRate" value={at('insuranceRate')} globals={globalParams}
              onChange={(v) => setParam('insuranceRate', v)} onCommit={commit} />
            {operating.hoa > 0 && <Line label="HOA" value={`$${formatMoney(operating.hoa)}`} />}
            <Line label="Maintenance" value={`$${formatMoney(operating.maintenance)}`} />
            <ParamField paramKey="maintenanceRate" value={at('maintenanceRate')} globals={globalParams}
              onChange={(v) => setParam('maintenanceRate', v)} onCommit={commit} />
            <Line label="CapEx reserve" value={`$${formatMoney(operating.capEx)}`} />
            <ParamField paramKey="capExRate" value={at('capExRate')} globals={globalParams}
              onChange={(v) => setParam('capExRate', v)} onCommit={commit} />
            <Line label="Management" value={`$${formatMoney(operating.management)}`} />
            <ParamField paramKey="managementRate" value={at('managementRate')} globals={globalParams}
              onChange={(v) => setParam('managementRate', v)} onCommit={commit} />
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-gray-200 dark:border-gray-700">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Net operating income</span>
            <span className="text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-100">
              ${formatMoney(operating.monthlyNOI)}<span className="text-gray-400 dark:text-gray-500 font-normal"> ({formatPercent(operating.capRate)} cap)</span>
            </span>
          </div>

          {/* Below NOI is where the strategies part company: a rental services its purchase
              mortgage, a BRRRR services the loan that replaced it. */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Financing</span>
            {financing.costs.map((line) => (
              <Line key={line.label} label={line.label} value={`$${formatMoney(line.value)}`} />
            ))}
          </div>

          <div className="space-y-1 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div className="flex justify-between items-center">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{financing.headline.label}</span>
              <span className="text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-100">${formatMoney(financing.headline.value)}</span>
            </div>
            {financing.returns.map((line) => (
              <Line key={line.label} label={line.label} value={line.text} muted />
            ))}
          </div>
        </div>
      );
    }

    // Purchase dropdown: house facts (price, cash in) plus the deal-structure rates,
    // each showing the global default as a placeholder until this house overrides it.
    return (
      <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-3">
        <ParamField
          paramKey="price"
          value={at('price')}
          globals={globalParams}
          onChange={(v) => setParam('price', v)}
          onCommit={commit}
          testId="purchase-price-field"
          placeholder={displayPrice(house.price)}
        />
        <div className="space-y-2 rounded-md border border-gray-200 p-2.5 dark:border-gray-700" data-testid="down-payment-control">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <span
                title={downPaymentIsOverridden ? 'Overridden for this house' : 'Inherited from global defaults'}
                className={`h-1.5 w-1.5 rounded-full ${downPaymentIsOverridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
              />
              Down payment
            </span>
            <div className="flex rounded bg-gray-100 p-0.5 dark:bg-gray-900" role="group" aria-label="Down payment input mode">
              {(['percent', 'dollars'] as DownPaymentMode[]).map((inputMode) => (
                <button
                  key={inputMode}
                  type="button"
                  data-testid={`down-payment-mode-${inputMode}`}
                  aria-pressed={resolvedDownPaymentMode === inputMode}
                  className={`min-w-8 rounded px-2 py-1 text-xs font-medium ${resolvedDownPaymentMode === inputMode
                    ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-700 dark:text-gray-100'
                    : 'text-gray-500 dark:text-gray-400'}`}
                  onClick={() => changeDownPaymentMode(inputMode)}
                >
                  {inputMode === 'percent' ? '%' : '$'}
                </button>
              ))}
            </div>
          </div>

          {resolvedDownPaymentMode === 'percent' ? (
            <ParamField paramKey="percentDown" value={at('percentDown')} globals={globalParams}
              onChange={(v) => setParam('percentDown', v)} onCommit={commit} />
          ) : (
            <div className="flex items-center gap-2">
              <label className="flex-1 text-sm text-gray-600 dark:text-gray-300" htmlFor={`down-payment-dollars-${houseKey(house)}`}>
                Cash amount
              </label>
              <input
                id={`down-payment-dollars-${houseKey(house)}`}
                data-testid="down-payment-dollars"
                type="text"
                inputMode="decimal"
                className={`w-28 rounded border p-1 text-right text-sm text-gray-700 dark:bg-gray-700 dark:text-gray-300 ${localDownPaymentDollars !== null
                  ? 'border-blue-400 dark:border-blue-500'
                  : 'border-gray-300 dark:border-gray-600'}`}
                placeholder={`$${globalParams.downPaymentDollars.toLocaleString()}`}
                value={downPaymentDollarBuffer.text}
                onChange={(event) => downPaymentDollarBuffer.handleInput(event.target.value)}
                onBlur={downPaymentDollarBuffer.handleBlur}
              />
            </div>
          )}

          {analysis && (
            <div className="grid grid-cols-3 gap-2 border-t border-gray-100 pt-2 text-[11px] dark:border-gray-700">
              <div><span className="block text-gray-400">Actual down</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(analysis.params.downPayment).toLocaleString()} · {analysis.params.effectiveDownPaymentPercent.toFixed(1)}%</span></div>
              <div><span className="block text-gray-400">Loan</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(Math.max(analysis.params.price - analysis.params.downPayment, 0)).toLocaleString()}</span></div>
              <div><span className="block text-gray-400">Monthly debt</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(result.ok && result.analysis.mode === 'rental'
                ? result.analysis.detail.monthlyPrincipalAndInterest
                : result.ok ? result.analysis.detail.monthlyInterest : 0).toLocaleString()}</span></div>
            </div>
          )}
          {downPaymentIsOverridden && (
            <button type="button" className="text-xs text-blue-600 hover:underline dark:text-blue-400" onClick={resetDownPayment}>
              Use global down payment
            </button>
          )}
        </div>
        <ParamField paramKey="interestRate" value={at('interestRate')} globals={globalParams}
              onChange={(v) => setParam('interestRate', v)} onCommit={commit} />
        <ParamField
          paramKey="additionalCashInvestment"
          value={at('additionalCashInvestment') === 0 ? null : at('additionalCashInvestment')}
          globals={globalParams}
          onChange={(v) => setParam('additionalCashInvestment', v ?? 0)}
          onCommit={commit}
          testId="additional-cash-field"
        />
        {/* Read off the shared summary, not the mode's own numbers: a BRRRR's answer is what
            is still tied up after the refinance, which is a different field entirely. */}
        {summary && (
          <p className="text-xs text-gray-400 dark:text-gray-500 pt-1">
            {summary.label}: ${formatMoney(summary.totalCashInvested)}
          </p>
        )}
      </div>
    );
  };

  // A house you added is always visible. If the numbers can't be computed we say why,
  // rather than rendering nothing and leaving you to guess.
  return (
    <div
      ref={cardRef}
      data-testid="house-card"
      data-property-id={house.propertyID}
      onMouseEnter={() => onMapHighlight?.(houseKey(house))}
      onMouseLeave={() => onMapHighlight?.(null)}
      onFocusCapture={() => onMapHighlight?.(houseKey(house))}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onMapHighlight?.(null);
      }}
      className={`bg-gray-50 dark:bg-gray-800 p-4 rounded-lg mb-4 text-gray-700 dark:text-gray-300 shadow-sm border transition-colors ${
        highlighted ? 'border-purple-500 ring-2 ring-purple-400' : 'border-gray-200 dark:border-gray-700'
      }`}
    >
      <div className="flex w-full items-center gap-1">
        <button
          type="button"
          data-testid="toggle-house-card"
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => {
            setExpanded((isExpanded) => !isExpanded);
            setOpenSection(null);
          }}
        >
          <span
            data-testid="house-status-dot"
            aria-label={primaryMetricStatus}
            title={primaryMetricStatus}
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${primaryToneDotClasses[primaryTone]}`}
          />
          <span className="min-w-0 flex-1 break-words text-base font-medium leading-snug text-gray-900 dark:text-white">
            {house.address || 'Address unavailable'}
          </span>
        </button>
        <BoundedTooltip
          disabled={mapLocationAvailable}
          label="Location unavailable"
          testId="map-location-tooltip"
          content={<>Location unavailable. Try <strong>Enrich</strong> to capture it from {SITE_NAMES[house.source ?? 'redfin']}.</>}
        >
          <button
            type="button"
            aria-label={!mapLocationAvailable
              ? `Location unavailable for ${house.address || 'house'}; enrich from ${SITE_NAMES[house.source ?? 'redfin']} to add coordinates`
              : mapVisible
              ? `Hide ${house.address || 'house'} from map`
              : `Show ${house.address || 'house'} on map`}
            aria-pressed={mapLocationAvailable && mapVisible}
            aria-disabled={!mapLocationAvailable}
            title={mapLocationAvailable ? (mapVisible ? 'Hide from map' : 'Show on map') : undefined}
            className={`rounded p-1.5 transition-colors ${
              !mapLocationAvailable
                ? 'cursor-not-allowed bg-red-50 text-red-600 ring-1 ring-red-200 dark:bg-red-950 dark:text-red-400 dark:ring-red-800'
                : mapVisible
                ? 'bg-pink-100 text-pink-600 ring-1 ring-pink-300 dark:bg-pink-950 dark:text-pink-300 dark:ring-pink-700'
                : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-300'
            }`}
            onClick={() => {
              if (mapLocationAvailable) onShowOnMap?.(house);
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 6.75 3 3v13.5l6 3.75 6-3.75 6 3.75V6.75L15 3 9 6.75Zm0 0v13.5M15 3v13.5" />
            </svg>
          </button>
        </BoundedTooltip>
        <button
          type="button"
          aria-label={`Enrich ${house.address || 'house'} from ${SITE_NAMES[house.source ?? 'redfin']}`}
          title={!mapLocationAvailable
            ? `Open ${SITE_NAMES[house.source ?? 'redfin']} to enrich this house and capture its map location`
            : house.details?.enrichedAt
            ? `Refresh enrichment from ${SITE_NAMES[house.source ?? 'redfin']} (last updated ${new Date(house.details.enrichedAt).toLocaleString()})`
            : `Open ${SITE_NAMES[house.source ?? 'redfin']} and enrich this house`}
          className={`rounded p-1.5 transition-colors ${
            house.details?.enrichedAt
              ? 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950'
              : 'text-violet-500 hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-950'
          }`}
          onClick={() => window.open(house.url, '_blank')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m12 3 1.15 3.35L16.5 7.5l-3.35 1.15L12 12l-1.15-3.35L7.5 7.5l3.35-1.15L12 3Zm6 9 .8 2.2L21 15l-2.2.8L18 18l-.8-2.2L15 15l2.2-.8L18 12ZM6.5 13l1.05 2.95L10.5 17l-2.95 1.05L6.5 21l-1.05-2.95L2.5 17l2.95-1.05L6.5 13Z" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={`Open listing on ${SITE_NAMES[house.source ?? 'redfin']}`}
          title={`Open on ${SITE_NAMES[house.source ?? 'redfin']}`}
          className="rounded p-1.5 text-blue-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950"
          onClick={() => window.open(house.url, '_blank')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Remove house"
          title="Remove house"
          className="rounded p-1.5 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
          onClick={() => {
            chrome.runtime.sendMessage({
              action: "removeHouse",
              propertyID: house.propertyID,
              source: house.source,
              address: house.address
            });
            onRemoved?.(house.address);
          }}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={expanded ? 'Collapse house details' : 'Expand house details'}
          aria-expanded={expanded}
          className="rounded p-1 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          onClick={() => {
            setExpanded((isExpanded) => !isExpanded);
            setOpenSection(null);
          }}
        >
          <DropdownArrow isOpen={expanded} />
        </button>
      </div>

      {expanded && (<>
      <div className="pt-3">
        <div className="space-y-3">
          <div className="flex items-baseline gap-2 text-sm">
            <span className="font-medium text-gray-700 dark:text-gray-300 tabular-nums">{displayPrice(house.price)}</span>
            <span className="text-gray-500 dark:text-gray-400">
              {house.beds ?? '—'} bd · {house.baths ?? '—'} ba
            </span>
          </div>
          {house.details?.tax?.annualAmount != null && (
            <div className="text-xs text-gray-500 dark:text-gray-400">
              Property tax: ${house.details.tax.annualAmount.toLocaleString()}/yr
              {house.details.tax.year ? ` (${house.details.tax.year})` : ''}
              {house.details.tax.sourceLabel ? ` · ${house.details.tax.sourceLabel}` : ''}
            </div>
          )}

          <ModePicker
            house={house}
            globalParams={globalParams}
            overrides={overrides}
            onPick={pickMode}
          />

          {/*
            One line, three metrics, chosen once in the panel. Without rent there are no
            returns to show, so the hint takes the strip's place rather than sitting under a
            row of dashes -- that stacking was most of the card's wasted height.
          */}
          {/*
            Order matters. A failure comes first because it is the one thing entering more
            numbers cannot fix -- an unreadable price stays unreadable however much rent you
            type. Only then does a missing input become a prompt rather than an error: a flip
            with no after-repair value is unfinished, not broken.
          */}
          {analysis === null ? (
            <div
              data-testid="analysis-error"
              className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200 text-left"
            >
              {analysisReason}
            </div>
          ) : missing !== null ? (
            <p data-testid="needs-rent-hint" className="text-xs text-gray-400 dark:text-gray-500">
              {PROMPT_FOR_MISSING[missing] ?? 'Enter the remaining details below to see returns'}
            </p>
          ) : (
            /* Equal thirds rather than justify-between: the strip is always exactly
               CARD_METRIC_COUNT chips, and fixed columns keep them aligned down the board
               instead of shifting with each card's value widths. */
            <div data-testid="verdict-strip" className="grid grid-cols-3 gap-2">
              {metricDefs.map((metric) => (
                <StatChip
                  key={metric.key}
                  label={metric.label}
                  longLabel={metric.longLabel}
                  formula={metric.formula}
                  formulaNote={metric.formulaNote}
                  testId={metric.testId}
                  value={metric.format(analysis)}
                  tone={metric.tone(analysis)}
                />
              ))}
            </div>
          )}
          <div className="mt-1.5 flex justify-end">
            <button
              type="button"
              data-testid="toggle-card-metrics"
              aria-expanded={metricEditorOpen}
              className={`text-[11px] hover:underline ${hasCustomCardMetrics
                ? 'font-medium text-violet-600 dark:text-violet-400'
                : 'text-gray-400 dark:text-gray-500'}`}
              onClick={() => setMetricEditorOpen((open) => !open)}
            >
              {hasCustomCardMetrics ? 'Custom metrics' : 'Card metrics'}
            </button>
          </div>
          {metricEditorOpen && (
            <div data-testid="card-metric-editor" className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-2.5 text-left dark:border-gray-700 dark:bg-gray-800">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
                  Metrics for this {MODES[mode].label.toLowerCase()}
                </span>
                <span className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  {hasCustomCardMetrics ? 'Custom' : 'Using global'}
                </span>
              </div>
              <MetricSelects
                mode={mode}
                selected={cardMetrics}
                idPrefix={`house-${house.propertyID}-metric-`}
                ariaPrefix="This card metric"
                onChange={(next) => { void persistCardMetrics({ ...localCardMetrics, [mode]: next }); }}
              />
              {hasCustomCardMetrics && (
                <button
                  type="button"
                  className="mt-2 text-xs text-blue-600 hover:underline dark:text-blue-400"
                  onClick={() => {
                    const next = { ...localCardMetrics };
                    delete next[mode];
                    void persistCardMetrics(next);
                  }}
                >
                  Use global metrics
                </button>
              )}
            </div>
          )}
          {/*
            TODO(rent-model): house.taxError and house.rentError were surfaced here, but no
            tax or rent service is running, so every capture showed a failure message for a
            feature that doesn't exist yet. The background worker still records both fields;
            re-render them here once the model service is real.
          */}

          {/*
            Full-width rows, not a 3-column grid. The side panel is ~320px of content;
            three columns of label + input + chevron gave each about 100px, which
            collided the headings into each other and squeezed the inputs down to a
            single visible character.
          */}
          {/*
            One row per section the mode declares, rather than three hardcoded ones. A flip
            has no rent row and does have a rehab row; neither is knowable here, so neither is
            written here.
          */}
          <div className="space-y-1.5">
            {MODES[mode].sections.map((section) => (
              <div key={section.id} className="flex items-center gap-2">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium w-20 shrink-0">{section.label}</span>
                {/* Rent is the one summary that is also an input -- it is the number people
                    change most, and burying it one click down was the old card's worst tax. */}
                {section.id === 'rent' && unitRentEnabled ? (
                  <ReadOnlyRowValue value={`$${Number(sliderValue).toLocaleString()} · ${unitRent?.groups.reduce((total, group) => total + group.quantity, 0) ?? 0} units`} />
                ) : section.id === 'rent' ? (
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="rent-field"
                    className="flex-1 min-w-0 border border-gray-300 dark:border-gray-600 rounded p-1 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm tabular-nums"
                    placeholder={predictedRent ? `$${predictedRent.mid.toLocaleString()}` : 'Enter rent'}
                    value={rentBuffer.text}
                    onChange={(e) => rentBuffer.handleInput(e.target.value)}
                    onBlur={rentBuffer.handleBlur}
                  />
                ) : (
                  <ReadOnlyRowValue value={sectionSummary(section.id)} />
                )}
                <button
                  type="button"
                  data-testid={TOGGLE_TEST_IDS[section.id] ?? `toggle-${section.id}`}
                  aria-label={`${section.label} details`}
                  className="text-gray-600 dark:text-gray-300 rounded transition-colors shrink-0"
                  onClick={() => setOpenSection(openSection === section.id ? null : section.id)}
                >
                  <DropdownArrow isOpen={openSection === section.id} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* No summary footer: it repeated Cash Flow and Cash-on-Cash, which the verdict
          strip above already shows on every card. */}
      {/*
        A section left open across a mode switch may no longer exist in the new mode
        (Flip has no 'rent' section) -- `find` then returns undefined, and rendering
        that unconditionally used to crash the whole panel with no error boundary to
        catch it. Falling back to null here, rather than to some other section, is
        deliberate: a mode switch closing whatever was open is the same "start clean"
        behaviour ModePicker already gives the rest of the card.
      */}
      {openSection && (() => {
        const section = MODES[mode].sections.find((s) => s.id === openSection);
        return section ? renderSection(section) : null;
      })()}
      </>)}
    </div>
  )
}

/**
 * Sorting is keyed on a metric rather than its own closed list of orders, which is what lets
 * a mixed-mode board sort at all: a flip has no cap rate to rank by, and a hardcoded 'caprate'
 * case would have had nothing sensible to return for one.
 */
export type SortOrder = 'newest' | MetricKey;

export const NEWEST_FIRST_LABEL = 'Newest first';

/** The metric a sort order ranks by, or null for houses that don't compute a real value for it (they sink to the bottom). */
function sortMetric(house: House, order: SortOrder, globalParams: GlobalParameters): number | null {
  if (order === 'newest') return null;

  // Through the mode seam, so a house saved under a different mode is ranked by that mode's
  // arithmetic rather than always as a rental.
  const result = analyzeStoredHouse(house, globalParams);
  if (!result.ok) return null;

  const mode = resolveMode(house.localParams?.mode ?? null, globalParams.mode).value;
  // A house whose mode doesn't offer this metric has no opinion about it, and one that is
  // missing a required input hasn't earned a ranking yet. Both sink rather than sorting as 0.
  if (missingRequirement(mode, storedOverrides(house))) return null;
  const metric = MODES[mode].metrics.find((candidate) => candidate.key === order);
  if (!metric) return null;

  return metric.value(result.analysis.detail);
}

/**
 * Every metric offered by at least one mode present on the board, in registry order.
 *
 * Scoped to the modes actually in use rather than to all of them: offering to sort a board of
 * rentals by flip ROI would rank every house null, which reads as the sort being broken.
 */
export function sortableMetrics(houses: House[], globalParams: GlobalParameters): MetricKey[] {
  const modes = new Set(
    houses.map((house) => resolveMode(house.localParams?.mode ?? null, globalParams.mode).value)
  );
  const offered = new Set<MetricKey>();
  for (const mode of modes) {
    for (const metric of MODES[mode].metrics) offered.add(metric.key);
  }
  return (Object.keys(METRICS) as MetricKey[]).filter((key) => offered.has(key));
}

export function sortHouses(houses: House[], order: SortOrder, globalParams: GlobalParameters): House[] {
  const newestFirst = [...houses].reverse();
  if (order === 'newest') return newestFirst;

  // Houses without a computable value for this metric sink to the bottom rather
  // than being hidden -- a saved house should never disappear from the list.
  return newestFirst
    .map((house) => ({ house, value: sortMetric(house, order, globalParams) }))
    .sort((a, b) => {
      if (a.value === null && b.value === null) return 0;
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    })
    .map((entry) => entry.house);
}

function InvestorSidecarPanel() {
  const [houses, setHouses] = useState<House[]>([]);
  const [globalParams, setGlobalParams] = useState<GlobalParameters>(DEFAULT_GLOBAL_PARAMETERS);
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [undoState, setUndoState] = useState<UndoSummary>({ depth: 0, label: null });
  const [notices, setNotices] = useState<SidecarNotice[]>([]);
  const [successNotice, setSuccessNotice] = useState<TransientSidecarNotice | null>(null);
  /** What the toast is currently offering to undo. Null hides it. */
  const [toast, setToast] = useState<string | null>(null);
  const [mapVisibility, setMapVisibility] = useState<MapVisibilityState>({
    defaultVisible: false,
    exceptions: []
  });
  /** Set by a click on one of our pins on the site's own map; cleared a few seconds later
   *  so the ring is a flash, not a permanent marker. */
  const [highlightedHouseKey, setHighlightedHouseKey] = useState<string | null>(null);
  /** How many saved-with-coordinates houses are currently pinned on the visible map, from
   *  the content script's own reconciliation -- null until one ever reports in. */
  const [mapStatus, setMapStatus] = useState<{ shown: number; total: number; missing: number } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const previousSize = root.style.fontSize;
    const previousSetting = root.dataset.sidecarFontSize;
    root.style.fontSize = `${PANEL_FONT_PIXELS[globalParams.fontSize]}px`;
    root.dataset.sidecarFontSize = globalParams.fontSize;
    return () => {
      root.style.fontSize = previousSize;
      if (previousSetting) root.dataset.sidecarFontSize = previousSetting;
      else delete root.dataset.sidecarFontSize;
    };
  }, [globalParams.fontSize]);

  useEffect(() => {
    if (!highlightedHouseKey) return;
    const timer = setTimeout(() => setHighlightedHouseKey(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightedHouseKey]);

  const requestUndo = useCallback(async () => {
    setToast(null);
    try {
      const response = await chrome.runtime.sendMessage({ action: 'undo' });
      if (response && response.ok === false) console.error('Could not undo:', response.reason);
    } catch (error) {
      console.error('Error undoing:', error);
    }
  }, []);

  /**
   * The keyboard half. The toast is what people will actually use in a side panel, but a
   * binding costs nothing and is what anyone reaches for first after a mis-click.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'z' || !(event.metaKey || event.ctrlKey) || event.shiftKey) return;
      // Never steal undo from a field being typed in; the text buffer owns that.
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      event.preventDefault();
      void requestUndo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestUndo]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const result = await chrome.storage.local.get([
          'storedHouses', 'globalParams', 'mapVisibility', 'showHousesOnMap', 'sidecarNotices'
        ]);
        if (result.storedHouses) {
          setHouses(result.storedHouses);
        }
        if (result.globalParams) {
          // Merges over the defaults so a panel saved before the newer assumption fields
          // existed still gets real values instead of silent zeros, then applies any
          // pending defaults migration. The persist effect below writes the result back,
          // so the migration runs once. Old keys (primaryMetric) linger in storage
          // harmlessly -- nothing reads them.
          setGlobalParams(migrateGlobalParams(result.globalParams));
        }
        if (Array.isArray(result.sidecarNotices)) {
          setNotices(result.sidecarNotices);
        }
        const storedMapVisibility = result.mapVisibility as Partial<MapVisibilityState> | undefined;
        setMapVisibility({
          defaultVisible: typeof storedMapVisibility?.defaultVisible === 'boolean'
            ? storedMapVisibility.defaultVisible
            : Boolean(result.showHousesOnMap),
          exceptions: Array.isArray(storedMapVisibility?.exceptions)
            ? storedMapVisibility.exceptions.filter((key): key is string => typeof key === 'string')
            : []
        });
      } catch (error) {
        console.error("Error loading data:", error);
      }
    };

    loadData();

    const messageListener = (message: unknown) => {
      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'updateSidePanel' &&
        Array.isArray((message as { houses?: unknown }).houses)
      ) {
        setHouses((message as { houses: House[] }).houses);
        // The worker owns the log; the panel is told only how deep it is and what the top
        // entry was, which is enough to label a button and not enough to write one.
        const undo = (message as { undo?: UndoSummary }).undo;
        if (undo) setUndoState(undo);
        return;
      }

      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'sidecarNoticesUpdated' &&
        Array.isArray((message as { notices?: unknown }).notices)
      ) {
        setNotices((message as { notices: SidecarNotice[] }).notices);
        return;
      }

      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'sidecarTransientNotice'
      ) {
        const incoming = (message as { notice?: Partial<TransientSidecarNotice> }).notice;
        if (incoming && typeof incoming.message === 'string'
            && (incoming.source === 'redfin' || incoming.source === 'zillow' || incoming.source === 'homes')) {
          setSuccessNotice({
            id: `${Date.now()}-${Math.random()}`,
            source: incoming.source,
            address: typeof incoming.address === 'string' ? incoming.address : null,
            message: incoming.message
          });
        }
        return;
      }

      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'highlightHouse'
      ) {
        const key = (message as { key?: unknown }).key;
        if (typeof key === 'string') setHighlightedHouseKey(key);
        return;
      }

      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'mapPinStatus'
      ) {
        const shown = (message as { shown?: unknown }).shown;
        const total = (message as { total?: unknown }).total;
        const missing = (message as { missing?: unknown }).missing;
        if (typeof shown === 'number' && typeof total === 'number') {
          setMapStatus({ shown, total, missing: typeof missing === 'number' ? missing : 0 });
        }
        return;
      }

      if (
        typeof message === 'object' && message !== null &&
        (message as { action?: string }).action === 'mapVisibilityUpdated'
      ) {
        const state = (message as { state?: Partial<MapVisibilityState> }).state;
        if (typeof state?.defaultVisible === 'boolean' && Array.isArray(state.exceptions)) {
          setMapVisibility({
            defaultVisible: state.defaultVisible,
            exceptions: state.exceptions.filter((key): key is string => typeof key === 'string')
          });
        }
      }
    };

    chrome.runtime.onMessage.addListener(messageListener);
    return () => chrome.runtime.onMessage.removeListener(messageListener);
  }, []);

  useEffect(() => {
    if (globalParams.isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [globalParams.isDarkMode]);

  useEffect(() => {
    chrome.storage.local.set({ globalParams });
  }, [globalParams]);

  const highlightMapHouse = useCallback((key: string | null) => {
    chrome.runtime.sendMessage({ action: 'highlightMapHouse', key }).catch(() => {});
  }, []);

  const mapExceptions = useMemo(() => new Set(mapVisibility.exceptions), [mapVisibility.exceptions]);
  const houseIsVisible = useCallback((house: House) => {
    const excepted = mapExceptions.has(houseKey(house));
    return excepted ? !mapVisibility.defaultVisible : mapVisibility.defaultVisible;
  }, [mapExceptions, mapVisibility.defaultVisible]);
  const visibleHouseCount = houses.filter(houseIsVisible).length;

  const toggleHouseOnMap = useCallback(async (house: House) => {
    if (!houseHasMapCoordinates(house)) return;
    const key = houseKey(house);
    const response = await chrome.runtime.sendMessage({ action: 'toggleMapHouse', key });
    if (response?.ok && response.state) setMapVisibility(response.state);
    if (houseIsVisible(house) === false) {
      chrome.runtime.sendMessage({ action: 'focusMapHouse', key }).catch(() => {});
    }
  }, [houseIsVisible]);

  const toggleAllMapHouses = useCallback(async () => {
    const response = await chrome.runtime.sendMessage({
      action: 'setMapDefault',
      visible: !mapVisibility.defaultVisible
    });
    if (response?.ok && response.state) setMapVisibility(response.state);
  }, [mapVisibility.defaultVisible]);

  const dismissNotice = useCallback((id: string) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
    chrome.runtime.sendMessage({ action: 'dismissSidecarNotice', id }).catch(() => {});
  }, []);
  const dismissSuccessNotice = useCallback(() => setSuccessNotice(null), []);

  return (
    <div className={`min-h-screen p-4 ${globalParams.isDarkMode ? 'dark bg-gray-900' : 'bg-gray-100'}`}>
      <Title />
      <ParametersSelector 
        parameters={globalParams} 
        setParameters={setGlobalParams}
      />
      <NoticeCenter
        notices={notices}
        onDismiss={dismissNotice}
        aboveUndo={Boolean(toast && undoState.depth > 0)}
      />
      {successNotice && (
        <SuccessToast notice={successNotice} onDismiss={dismissSuccessNotice} />
      )}
      {houses.length > 0 && (
        <div className="flex items-center gap-2 mb-3">
          <button
            type="button"
            onClick={toggleAllMapHouses}
            aria-pressed={mapVisibility.defaultVisible}
            className={`text-sm rounded px-2 py-1 border transition-colors ${
              mapVisibility.defaultVisible
                ? 'bg-purple-600 border-purple-600 text-white'
                : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200'
            }`}
          >
            {mapVisibility.defaultVisible ? 'Hide all from map' : 'Show all on map'}
          </button>
          {/* Never a claim that every saved house is pinned -- off-viewport houses are
              never forced into view (docs/map-linking.md, anti-bot posture), so this is
              the honest alternative to a silent gap. */}
          {visibleHouseCount > 0 && mapStatus && (
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {mapStatus.shown} of {mapStatus.total} located shown
              {mapStatus.missing > 0 ? ` · ${mapStatus.missing} missing location` : ''}
              {mapVisibility.exceptions.length > 0
                ? ` · ${mapVisibility.exceptions.length} individual override${mapVisibility.exceptions.length === 1 ? '' : 's'}`
                : ''}
            </span>
          )}
        </div>
      )}
      {houses.length > 1 && (
        // min-w-0 on the select's container lets it shrink instead of overflowing the
        // panel; the label is short enough to stay on one line at panel width.
        <div className="flex items-center gap-2 mb-3">
          <span className="text-sm text-gray-500 dark:text-gray-400 shrink-0">{houses.length} houses</span>
          <label htmlFor="sortOrderSelect" className="text-sm text-gray-500 dark:text-gray-400 shrink-0 ml-auto">Sort</label>
          <select
            id="sortOrderSelect"
            className="min-w-0 flex-1 max-w-[190px] rounded border border-gray-300 dark:border-gray-600 p-1 text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
          >
            <option value="newest">{NEWEST_FIRST_LABEL}</option>
            {/* The union of what the modes on this board actually offer, so the list never
                proposes ranking by a metric none of these houses computes. */}
            {sortableMetrics(houses, globalParams).map((key) => (
              <option key={key} value={key}>{METRICS[key].longLabel} (high to low)</option>
            ))}
          </select>
        </div>
      )}
      <div id="houseCardContainer" className="space-y-4">
        {houses.length > 0 ? (
          sortHouses(houses, sortOrder, globalParams).map(house => (
            <HouseCard
              key={houseKey(house)}
              house={house}
              globalParams={globalParams}
              onRemoved={(address) => setToast(`Removed ${address}`)}
              onModeChanged={(label) => setToast(`Switched to ${label}`)}
              onShowOnMap={toggleHouseOnMap}
              onMapHighlight={highlightMapHouse}
              mapVisible={houseIsVisible(house)}
              highlighted={highlightedHouseKey === houseKey(house)}
            />
          ))
        ) : (
          <p className="text-gray-600 dark:text-gray-400">No houses selected. Add a house to see details here.</p>
        )}
      </div>
      {/* Suppressed once the log is empty: the worker drops entries it can no longer apply, so
          offering an Undo that would do nothing is worse than offering none. */}
      {toast && undoState.depth > 0 && (
        <UndoToast message={toast} onUndo={requestUndo} onDismiss={() => setToast(null)} />
      )}
    </div>
  );
}

function Title() {
  const [exportState, setExportState] = useState<'idle' | 'exporting' | 'error'>('idle');

  const exportToExcel = () => {
    setExportState('exporting');
    chrome.storage.local.get(['storedHouses', 'globalParams'], async (result) => {
      try {
        const houses: House[] = result.storedHouses || [];
        // Same migration as the panel's load path, so an export can't compute against
        // assumptions the cards aren't using.
        const globalParams: GlobalParameters = migrateGlobalParams(result.globalParams || {});

        if (houses.length === 0) {
          setExportState('idle');
          return;
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);

        // Same analysis the cards render from, so the spreadsheet can never show numbers
        // that disagree with what's on screen -- now per strategy, because a flip and a
        // rental do not share a column set.
        const workbook = buildWorkbook(houses, globalParams);

        // Loaded on demand: xlsx is ~280 kB and is only needed the moment someone actually
        // exports, whereas the panel is opened and closed constantly.
        const { utils: XLSXUtils, writeFile } = await import('xlsx');

        const wb = XLSXUtils.book_new();
        const isFormula = (cell: WorkbookCell): cell is FormulaCell =>
          typeof cell === 'object' && cell !== null && 'formula' in cell;
        const excelCell = (cell: WorkbookCell) => {
          if (!isFormula(cell)) return cell;
          return {
            f: cell.formula.replace(/^=/, ''),
            t: cell.resultType === 'string' ? 's' : 'n',
            v: cell.resultType === 'string' ? '' : 0,
            z: cell.numberFormat
          };
        };
        const addSheet = (sheet: ExportSheet) => {
          const rows = [sheet.headers, ...sheet.rows.map((row) => row.map(excelCell))];
          const ws = XLSXUtils.aoa_to_sheet(rows as unknown[][]);
          ws['!cols'] = sheet.widths.map((wch) => ({ wch }));
          ws['!autofilter'] = {
            ref: `A1:${XLSXUtils.encode_col(sheet.headers.length - 1)}${sheet.rows.length + 1}`
          };

          const urlColumn = sheet.headers.findIndex((header) => header.endsWith('URL'));
          if (urlColumn >= 0) {
            for (let index = 0; index < sheet.rows.length; index += 1) {
              const url = sheet.rows[index][urlColumn];
              if (typeof url !== 'string' || !url) continue;
              const ref = XLSXUtils.encode_cell({ r: index + 1, c: urlColumn });
              if (ws[ref]) ws[ref].l = { Target: url };
            }
          }

          XLSXUtils.book_append_sheet(wb, ws, sheet.name);
        };

        addSheet(workbook.houses);
        addSheet(workbook.comps);
        writeFile(wb, `investor-sidecar-${timestamp}.xlsx`, { cellStyles: true });
        setExportState('idle');
      } catch (error) {
        console.error('Export to Excel failed:', error);
        setExportState('error');
      }
    });
  };

  return (
    /* text-center is explicit because the centring used to be inherited from App.css's
       leftover Vite-template `#root { text-align: center }`, which also cost the panel 2rem
       of padding on each side -- 20% of its width at 320px. */
    <div className="mb-6 text-center">
      <h1 className="text-2xl font-bold mb-2 text-gray-900 dark:text-white">Investor Sidecar</h1>
      <button
        onClick={exportToExcel}
        disabled={exportState === 'exporting'}
        className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {exportState === 'exporting' ? 'Exporting…' : 'Export to Excel'}
      </button>
      {exportState === 'error' && (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400">
          Export failed. Check the browser console for details and try again.
        </p>
      )}
    </div>
  );
}

/** Exported for tests: the global-assumption fields and the card-metric pickers. */
export function ParametersSelector({
  parameters, 
  setParameters 
}: { 
  parameters: GlobalParameters, 
  setParameters: (params: GlobalParameters) => void 
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="mb-6 bg-gray-50 dark:bg-gray-800 rounded-lg p-4 shadow-sm border border-gray-200 dark:border-gray-700">
      <div className="flex justify-between items-center cursor-pointer" onClick={() => setIsExpanded(!isExpanded)}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Global Parameters</h2>
        <div className="flex items-center space-x-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setParameters({
                ...parameters,
                isDarkMode: !parameters.isDarkMode
              });
            }}
            className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-700"
          >
            {parameters.isDarkMode ? (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-gray-800 dark:text-yellow-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-gray-800" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            )}
          </button>
          <svg 
            className={`w-6 h-6 transform transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''} text-black dark:text-gray-200`}
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      <div className={`space-y-5 mt-4 transition-all duration-200 ${isExpanded ? 'block' : 'hidden'}`}>
        <p className="text-xs text-gray-500 dark:text-gray-400 -mt-1">
          These are your defaults. Every house inherits them until its own Purchase or Expenses dropdown overrides a specific field.
        </p>

        <div>
          <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Text size</span>
          <div className="grid grid-cols-3 rounded-md bg-gray-100 p-0.5 dark:bg-gray-900" role="group" aria-label="Panel text size">
            {(['compact', 'standard', 'large'] as PanelFontSize[]).map((size) => {
              const selected = parameters.fontSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  data-testid={`font-size-${size}`}
                  aria-pressed={selected}
                  className={`rounded px-2 py-1.5 text-xs font-medium capitalize transition-colors ${selected
                    ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-700 dark:text-gray-100'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                  onClick={() => setParameters({ ...parameters, fontSize: size })}
                >
                  {size}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500 block mb-2">Financing</span>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 rounded-md border border-gray-200 p-2.5 dark:border-gray-700">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs text-gray-600 dark:text-gray-400">Default down payment</span>
                <div className="flex rounded bg-gray-100 p-0.5 dark:bg-gray-900" role="group" aria-label="Default down payment input mode">
                  {(['percent', 'dollars'] as DownPaymentMode[]).map((inputMode) => (
                    <button
                      key={inputMode}
                      type="button"
                      data-testid={`global-down-payment-mode-${inputMode}`}
                      aria-pressed={parameters.downPaymentMode === inputMode}
                      className={`min-w-9 rounded px-2 py-1 text-xs font-medium ${parameters.downPaymentMode === inputMode
                        ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-700 dark:text-gray-100'
                        : 'text-gray-500 dark:text-gray-400'}`}
                      onClick={() => setParameters({ ...parameters, downPaymentMode: inputMode })}
                    >
                      {inputMode === 'percent' ? '%' : '$'}
                    </button>
                  ))}
                </div>
              </div>
              {parameters.downPaymentMode === 'percent' ? (
                <GlobalNumberField id="percentDownInput" label="Percent of purchase price" value={parameters.percentDown} max={100}
                  onChange={(v) => setParameters({ ...parameters, percentDown: v ?? 0 })} />
              ) : (
                <GlobalNumberField id="downPaymentDollarsInput" label="Cash amount ($)" value={parameters.downPaymentDollars} suffix={null}
                  onChange={(v) => setParameters({ ...parameters, downPaymentDollars: v ?? 0 })} />
              )}
              <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">
                Houses can override both the input style and amount in Purchase.
              </p>
            </div>
            <GlobalNumberField id="interestRateInput" label="Interest rate" value={parameters.interestRate} max={20}
              onChange={(v) => setParameters({ ...parameters, interestRate: v ?? 0 })} />
            <GlobalNumberField id="pmiRateInput" label="PMI (under 20% down)" value={parameters.pmiRate} max={5}
              onChange={(v) => setParameters({ ...parameters, pmiRate: v ?? 0 })} />
          </div>
        </div>

        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500 block mb-2">Operating assumptions</span>
          <div className="grid grid-cols-2 gap-3">
            <GlobalNumberField id="propertyTaxRateInput" label="Property tax" value={parameters.propertyTaxRate ?? null} max={10}
              placeholder="e.g. 1.2"
              onChange={(v) => setParameters({ ...parameters, propertyTaxRate: v })} />
            <GlobalNumberField id="insuranceRateInput" label="Insurance" value={parameters.insuranceRate} max={5}
              onChange={(v) => setParameters({ ...parameters, insuranceRate: v ?? 0 })} />
            <GlobalNumberField id="vacancyRateInput" label="Vacancy" value={parameters.vacancyRate} max={100}
              onChange={(v) => setParameters({ ...parameters, vacancyRate: v ?? 0 })} />
            <GlobalNumberField id="maintenanceRateInput" label="Maintenance" value={parameters.maintenanceRate} max={100}
              onChange={(v) => setParameters({ ...parameters, maintenanceRate: v ?? 0 })} />
            <GlobalNumberField id="capExRateInput" label="CapEx reserve" value={parameters.capExRate} max={100}
              onChange={(v) => setParameters({ ...parameters, capExRate: v ?? 0 })} />
            <GlobalNumberField id="managementRateInput" label="Management" value={parameters.managementRate} max={100}
              onChange={(v) => setParameters({ ...parameters, managementRate: v ?? 0 })} />
            <GlobalNumberField id="closingCostRateInput" label="Closing costs" value={parameters.closingCostRate} max={20}
              onChange={(v) => setParameters({ ...parameters, closingCostRate: v ?? 0 })} />
          </div>
        </div>

        {/* Tiles rather than a select: there is width for them here, and the one-line
            description is what tells someone which strategy they are picking. */}
        {hasMultipleModes && (
          <div>
            <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500 block mb-2">Strategy</span>
            <div className="grid grid-cols-2 gap-2">
              {MODE_IDS.map((id) => {
                const selected = parameters.mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`global-mode-${id}`}
                    aria-pressed={selected}
                    className={`rounded-lg border p-2 text-left transition-colors ${
                      selected
                        ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950'
                        : 'border-gray-300 bg-white hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700'
                    }`}
                    onClick={() => setParameters({ ...parameters, mode: id })}
                  >
                    <span className={`block text-sm font-medium ${
                      selected ? 'text-blue-900 dark:text-blue-100' : 'text-gray-800 dark:text-gray-200'
                    }`}>
                      {MODES[id].label}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                      {MODES[id].description}
                    </span>
                  </button>
                );
              })}
            </div>
            {/* Said plainly because this control exists at two levels and only one of them is
                undoable: the per-card one goes through the worker, this one does not. */}
            <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
              Applies to every house that hasn't chosen its own.
            </p>
          </div>
        )}

        <div>
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500 block mb-2">Metrics on each card</span>
          <MetricSelects
            mode={resolveMode(null, parameters.mode).value}
            selected={cardMetricsFor(parameters, resolveMode(null, parameters.mode).value)}
            onChange={(next) => {
              const activeMode = resolveMode(null, parameters.mode).value;
              setParameters({
                ...parameters,
                cardMetrics: { ...parameters.cardMetrics, [activeMode]: next }
              });
            }}
          />
        </div>

      </div>
    </div>
  );
}

function PrivacyDisclosure({ onAccept }: { onAccept: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const accept = async () => {
    setSaving(true);
    setError(false);
    try {
      await chrome.storage.local.set({ [PRIVACY_CONSENT_KEY]: PRIVACY_CONSENT_VERSION });
      onAccept();
    } catch {
      setSaving(false);
      setError(true);
    }
  };

  return (
    <main className="min-h-screen bg-gray-100 p-4 text-gray-900">
      <section className="mx-auto max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-bold">Investor Sidecar</h1>
        <h2 className="mt-5 text-lg font-semibold">Before you start</h2>
        <p className="mt-2 text-sm leading-6 text-gray-700">
          Investor Sidecar reads real-estate listing details on Redfin, Zillow, and Homes.com
          to analyze properties and comparables you choose.
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-5 text-gray-700">
          <li>Saved properties, listing details, and calculator inputs stay in this browser.</li>
          <li>Tracked properties may refresh automatically when you open their detail pages.</li>
          <li>There are no accounts, analytics, ads, or developer-operated data servers.</li>
        </ul>
        <p className="mt-4 text-xs leading-5 text-gray-500">
          By continuing, you agree to this local use of supported listing-site content. Read the{' '}
          <a className="text-blue-700 underline" href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">
            privacy policy
          </a>.
        </p>
        <button
          type="button"
          onClick={accept}
          disabled={saving}
          className="mt-5 w-full rounded-lg bg-blue-700 px-4 py-2.5 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Continue'}
        </button>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            Chrome could not save your choice. Please try again.
          </p>
        )}
      </section>
    </main>
  );
}

function SidePanel() {
  const [consent, setConsent] = useState<'loading' | 'required' | 'accepted'>('loading');

  useEffect(() => {
    let active = true;
    chrome.storage.local.get(PRIVACY_CONSENT_KEY)
      .then((stored) => {
        if (!active) return;
        setConsent(
          stored[PRIVACY_CONSENT_KEY] === PRIVACY_CONSENT_VERSION ? 'accepted' : 'required'
        );
      })
      .catch(() => {
        if (active) setConsent('required');
      });
    return () => { active = false; };
  }, []);

  if (consent === 'loading') {
    return <p className="p-4 text-sm text-gray-600">Loading Investor Sidecar…</p>;
  }
  if (consent === 'required') {
    return <PrivacyDisclosure onAccept={() => setConsent('accepted')} />;
  }
  return <InvestorSidecarPanel />;
}

export default SidePanel
