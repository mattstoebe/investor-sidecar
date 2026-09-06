import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseMoney } from '../analysis';
import type { DownPaymentMode, OperatingBreakdown } from '../analysis';
import { DropdownArrow, ReadOnlyRowValue, StatChip, useNumericTextBuffer } from '../fields';
import { displayPrice, EM_DASH, formatMoney, formatPercent } from '../format';
import { enrichmentTabRequest, hasSupplementalListingDetails } from '../enrichment';
import { houseKey } from '../keys';
import { migrateTaxValueSource, paidTaxHistoryOptions, resolvePropertyTax } from '../listing-tax';
import { resolveCardMetrics } from '../metrics';
import type { MetricKey, StatTone } from '../metrics';
import { missingRequirement, MODES, resolveMode } from '../modes';
import type { ModeOverrides, SectionDef } from '../modes';
import type { PropertyTaxBaseline } from '../property-tax-baselines';
import RentRangeControl from '../RentRangeControl';
import { evidenceRangeBounds, migrateRentValueSource, resolveRentValue } from '../rent-values';
import type { RentValueSource } from '../rent-values';
import { cardMetricsFor } from '../settings';
import { SITE_NAMES } from '../site-labels';
import { grossUnitRent, validateUnitMix } from '../unit-rents';
import type { UnitRentConfig } from '../unit-rents';
import { useHouseParams } from '../useHouseParams';
import type { Comp, GlobalParameters, House, ModeId, ParamKey, RentEstimate, TaxValueSource } from '../types';
import type { DemoCardTarget } from '../demo-guide';
import { mergeDuplicateComps, samePhysicalComp } from '../../public/scripts/comp-dedupe.js';
import { CompSearchLinks, CompSummary } from './CompControls';
import type { CompSearchSource } from './CompControls';
import ExpensesSection from './ExpensesSection';
import MetricSelects from './MetricSelects';
import ModePicker from './ModePicker';
import ParamListSection from './ParamListSection';
import PurchaseSection from './PurchaseSection';
import RentSection from './RentSection';

const houseHasMapCoordinates = (house: Pick<House, 'latitude' | 'longitude'>) =>
  Number.isFinite(house.latitude) && Number.isFinite(house.longitude);

const compKey = (comp: Comp) => [
  comp.source, comp.propertyID, comp.kind,
  comp.kind === 'rent' ? (comp.unitGroupId ?? '') : ''
].join(':').replace(/:$/, '');

const TOGGLE_TEST_IDS: Record<string, string> = {
  purchase: 'toggle-purchase',
  rent: 'toggle-income',
  expenses: 'toggle-expenses'
};

const PROMPT_FOR_MISSING: Record<string, string> = {
  monthlyRent: 'Enter expected rent below to see returns',
  arv: 'Enter an after-repair value below to see the numbers'
};
export default function HouseCard({ house, globalParams, taxBaseline = null, onRemoved, onModeChanged, onShowOnMap, onMapHighlight, onExport, mapVisible, highlighted, compTargeted, demoTarget = null, demoSectionRequest = null, onSectionChanged }: {
  house: House,
  globalParams: GlobalParameters,
  taxBaseline?: PropertyTaxBaseline | null,
  onRemoved?: (address: string) => void,
  onModeChanged?: (label: string) => void,
  onShowOnMap?: (house: House) => void,
  onMapHighlight?: (key: string | null) => void,
  onExport?: (house: House) => Promise<void>,
  mapVisible?: boolean,
  highlighted?: boolean,
  compTargeted?: boolean,
  demoTarget?: DemoCardTarget | null,
  demoSectionRequest?: { id: number; section: string } | null,
  onSectionChanged?: (section: string | null) => void
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const appliedDemoRequest = useRef(0);
  const mapLocationAvailable = houseHasMapCoordinates(house);
  const listingDetailsComplete = hasSupplementalListingDetails(house);
  useEffect(() => {
    if (highlighted) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);

  const [openSection, setOpenSection] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [predictedRent, setPredictedRent] = useState<RentEstimate | null>(house.rentEstimate ?? null);
  const [unitRent, setUnitRent] = useState<UnitRentConfig | null>(house.localParams?.unitRent ?? null);
  const [editingUnitMix, setEditingUnitMix] = useState(false);
  const [metricEditorOpen, setMetricEditorOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [exportState, setExportState] = useState<'idle' | 'exporting' | 'error'>('idle');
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
  const [taxValueSource, setTaxValueSource] = useState<TaxValueSource>(() =>
    migrateTaxValueSource(
      house.localParams?.taxValueSource,
      house.localParams?.propertyTaxRate,
      house.apiTaxRate,
      taxBaseline
    )
  );
  const [zipTaxRate, setZipTaxRate] = useState<number | null>(house.localParams?.zipTaxRate ?? null);
  const [taxHistoryYear, setTaxHistoryYear] = useState<number | null>(
    house.localParams?.taxHistoryYear ?? null
  );
  const rentValueSourceRef = useRef(rentValueSource);
  const rentValueSourcePersistedRef = useRef(house.localParams?.rentValueSource !== undefined);
  const adoptedUnitRentRev = useRef(house.rev ?? 0);

  useEffect(() => {
    if (!demoSectionRequest || demoSectionRequest.id === appliedDemoRequest.current) return;
    if (!MODES[resolveMode(house.localParams?.mode ?? null, globalParams.mode).value]
      .sections.some((section) => section.id === demoSectionRequest.section)) return;
    appliedDemoRequest.current = demoSectionRequest.id;
    setExpanded(true);
    setOpenSection(demoSectionRequest.section);
    onSectionChanged?.(demoSectionRequest.section);
    window.setTimeout(() => {
      const target = cardRef.current?.querySelector<HTMLElement>(
        `[data-demo-section="${demoSectionRequest.section}"]`
      );
      target?.focus({ preventScroll: true });
      (target ?? cardRef.current)?.scrollIntoView({
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center'
      });
    }, 0);
  }, [demoSectionRequest, globalParams.mode, house.localParams?.mode, onSectionChanged]);

  useEffect(() => {
    if (!actionsMenuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!cardRef.current?.contains(event.target as Node)) setActionsMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActionsMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [actionsMenuOpen]);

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
    setTaxValueSource(migrateTaxValueSource(
      house.localParams?.taxValueSource,
      house.localParams?.propertyTaxRate,
      house.apiTaxRate,
      taxBaseline
    ));
    setZipTaxRate(house.localParams?.zipTaxRate ?? null);
    setTaxHistoryYear(house.localParams?.taxHistoryYear ?? null);
  }, [house.rev, house.apiTaxRate, house.localParams?.taxValueSource,
    house.localParams?.taxHistoryYear, house.localParams?.propertyTaxRate,
    house.localParams?.zipTaxRate, taxBaseline]);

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

  useEffect(() => {
    setPredictedRent(house.rentEstimate ?? null);
  }, [house.rentEstimate]);

  const mode = resolveMode(house.localParams?.mode ?? null, globalParams.mode).value;

  const taxHistoryOptions = useMemo(
    () => paidTaxHistoryOptions(house.details?.tax),
    [house.details?.tax]
  );
  const taxResolution = useMemo(() => resolvePropertyTax({
    tax: house.details?.tax,
    price: localPrice ?? parseMoney(house.price) ?? 0,
    localRate: params.propertyTaxRate ?? null,
    apiRate: house.apiTaxRate,
    globalRate: globalParams.propertyTaxRate,
    selection: taxValueSource,
    historyYear: taxHistoryYear,
    zipBaseline: taxBaseline,
    zipRateOverride: zipTaxRate
  }), [house.details?.tax, house.price, house.apiTaxRate, localPrice, params.propertyTaxRate,
    globalParams.propertyTaxRate, taxValueSource, taxHistoryYear, taxBaseline, zipTaxRate]);

  const overrides = useMemo<ModeOverrides>(() => ({
    ...params,
    propertyTaxRate: taxResolution.usesRate ? taxResolution.rate : null,
    monthlyRent: sliderValue,
    downPaymentMode: localDownPaymentMode,
    downPaymentDollars: localDownPaymentDollars
  }), [params, sliderValue, localDownPaymentMode, localDownPaymentDollars,
    taxResolution.usesRate, taxResolution.rate]);

  const result = useMemo(
    () => MODES[mode].analyze({
      house: {
        price: house.price,
        hoa: house.hoa,
        sqft: house.sqft,
        annualPropertyTax: taxResolution.usesRate ? null : taxResolution.annualAmount
      },
      overrides,
      globals: globalParams
    }),
    [house.price, house.hoa, house.sqft, overrides, globalParams, mode, taxResolution]
  );

  const changeTaxValueSource = (next: TaxValueSource) => {
    setTaxValueSource(next);
    setExtraLocalParam('taxValueSource', next);
    if (next === 'history' && taxHistoryYear === null) {
      const latestYear = taxHistoryOptions[0]?.year ?? null;
      setTaxHistoryYear(latestYear);
      setExtraLocalParam('taxHistoryYear', latestYear);
    }
    void commit();
  };

  const changeTaxHistoryYear = (year: number) => {
    setTaxHistoryYear(year);
    setExtraLocalParam('taxValueSource', 'history');
    setExtraLocalParam('taxHistoryYear', year);
    void commit();
  };

  const changePropertyTaxRate = (value: number | null) => {
    if (taxValueSource === 'zip') {
      setZipTaxRate(value);
      setExtraLocalParam('zipTaxRate', value);
      setExtraLocalParam('taxValueSource', 'zip');
      return;
    }
    setParam('propertyTaxRate', value);
    if (taxValueSource !== 'rate') {
      setTaxValueSource('rate');
      setExtraLocalParam('taxValueSource', 'rate');
    }
  };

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
    if (section.detail === 'rentChart') return renderRentSection();
    if (section.detail === 'expenseWaterfall') {
      return <ExpensesSection operating={operating} financing={financing} analysisReason={analysisReason}
        globalParams={globalParams} valueAt={at} setParam={setParam} commit={commit}
        taxResolution={taxResolution} taxValueSource={taxValueSource}
        taxBaseline={taxBaseline} taxRateValue={taxValueSource === 'zip'
          ? taxResolution.rate : at('propertyTaxRate')}
        taxRateIsOverridden={taxValueSource === 'zip'
          ? zipTaxRate !== null : at('propertyTaxRate') !== null}
        taxHistoryOptions={taxHistoryOptions} taxHistoryYear={taxResolution.historyYear}
        onTaxValueSourceChange={changeTaxValueSource}
        onTaxHistoryYearChange={changeTaxHistoryYear}
        onPropertyTaxRateChange={changePropertyTaxRate}
        demoHighlighted={demoTarget === 'analysis-issue'} />;
    }
    if (section.id === 'purchase') {
      const purchaseFinancing = analysis ? {
        downPayment: analysis.params.downPayment,
        effectiveDownPaymentPercent: analysis.params.effectiveDownPaymentPercent,
        price: analysis.params.price,
        monthlyDebt: result.ok && result.analysis.mode === 'rental'
          ? result.analysis.detail.monthlyPrincipalAndInterest
          : result.ok ? result.analysis.detail.monthlyInterest : 0
      } : null;
      return <PurchaseSection house={house} houseKey={houseKey(house)} globalParams={globalParams}
        valueAt={at} setParam={setParam} commit={commit}
        resolvedDownPaymentMode={resolvedDownPaymentMode}
        downPaymentIsOverridden={downPaymentIsOverridden}
        localDownPaymentDollars={localDownPaymentDollars}
        downPaymentDollarBuffer={downPaymentDollarBuffer}
        financing={purchaseFinancing} summary={summary}
        changeDownPaymentMode={changeDownPaymentMode} resetDownPayment={resetDownPayment} />;
    }

    const saleCompControls = (
      <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Sale comps</span>
          <CompSearchLinks kind="sold" onStart={(source) => findCompsForHouse('sold', source)} />
        </div>
        {soldComps.length > 0 && (
          <RentRangeControl value={Number(at('arv')) || null} comps={soldComps} bounds={soldBounds}
            valueKind="sale" onChange={(amount) => { setParam('arv', amount); void commit(); }} />
        )}
        <CompSummary comps={soldComps} onPick={(amount) => { setParam('arv', amount); void commit(); }} onRemove={removeComp} />
      </div>
    );
    return <ParamListSection section={section} globalParams={globalParams} valueAt={at}
      setParam={setParam} commit={commit} saleComps={saleCompControls} />;
  };

  const renderRentSection = () => (
    <RentSection
      house={house}
      editingUnitMix={editingUnitMix}
      setEditingUnitMix={setEditingUnitMix}
      unitRent={unitRent}
      setUnitRent={setUnitRent}
      unitRentEnabled={unitRentEnabled}
      sliderValue={Number(sliderValue) || 0}
      singleRent={Number(at('monthlyRent')) || 0}
      modeSelector={rentModeSelector()}
      persistUnitRent={persistUnitRent}
      findComps={(source, unitGroupId) => { void findCompsForHouse('rent', source, unitGroupId); }}
      updateUnitGroupRent={updateUnitGroupRent}
      removeComp={removeComp}
      predictedRent={predictedRent}
      breakEvenRent={rental?.breakEvenRent ?? null}
      rentValueSource={rentValueSource}
      rentComps={rentComps}
      setPropertyRent={(amount, commitNow = false) => setPropertyRent(amount, 'manual', commitNow)}
      demoHighlighted={demoTarget === 'rent-comps'}
      demoUnitGroupId={unitRentEnabled ? unitRent?.groups[0]?.id ?? null : null}
    />
  );

  const toggleSection = (sectionId: string) => {
    setOpenSection((current) => {
      const next = current === sectionId ? null : sectionId;
      onSectionChanged?.(next);
      return next;
    });
  };

  const analysisIssueText = analysisReason?.toLowerCase() ?? '';
  const analysisIssueSection = analysisIssueText.includes('tax')
    ? 'expenses'
    : analysisIssueText.includes('rent')
      ? 'rent'
      : 'purchase';

  const openListingForDetails = () => {
    const request = enrichmentTabRequest(house.url, house.source, house.propertyID);
    if (request) {
      chrome.runtime.sendMessage(request, () => { void chrome.runtime.lastError; });
    } else {
      window.open(house.url, '_blank');
    }
  };

  const removeHouse = () => {
    chrome.runtime.sendMessage({
      action: 'removeHouse',
      propertyID: house.propertyID,
      source: house.source,
      address: house.address
    });
    setActionsMenuOpen(false);
    onRemoved?.(house.address);
  };

  const exportProperty = async () => {
    if (!onExport || exportState === 'exporting') return;
    setExportState('exporting');
    try {
      await onExport(house);
      setExportState('idle');
    } catch (error) {
      console.error('Property export failed:', error);
      setExportState('error');
    }
  };

  // A house you added is always visible. If the numbers can't be computed we say why,
  // rather than rendering nothing and leaving you to guess.
  return (
    <div
      ref={cardRef}
      data-testid="house-card"
      data-property-id={house.propertyID}
      data-comp-targeted={compTargeted ? 'true' : undefined}
      onMouseEnter={() => onMapHighlight?.(houseKey(house))}
      onMouseLeave={() => onMapHighlight?.(null)}
      onFocusCapture={() => onMapHighlight?.(houseKey(house))}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onMapHighlight?.(null);
      }}
      className={`bg-gray-50 dark:bg-gray-800 p-4 rounded-lg mb-4 text-gray-700 dark:text-gray-300 shadow-sm border transition-colors ${
        compTargeted
          ? 'border-[#1E1B4B] ring-2 ring-[#1E1B4B] ring-offset-2 dark:ring-offset-gray-900'
          : highlighted
            ? 'border-purple-500 ring-2 ring-purple-400'
          : 'border-gray-200 dark:border-gray-700'
      }`}
    >
      <div className="relative flex w-full items-center gap-1">
        <button
          type="button"
          data-testid="toggle-house-card"
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => {
            setActionsMenuOpen(false);
            setExpanded((isExpanded) => !isExpanded);
            setOpenSection(null);
            onSectionChanged?.(null);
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
        {listingDetailsComplete && (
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
        )}
        {mapLocationAvailable && (
          <button
            type="button"
            aria-label={mapVisible
              ? `Hide ${house.address || 'house'} from map`
              : `Show ${house.address || 'house'} on map`}
            aria-pressed={Boolean(mapVisible)}
            title={mapVisible ? 'Hide from map' : 'Show on map'}
            className={`rounded p-1.5 transition-colors ${
              mapVisible
                ? 'bg-pink-100 text-pink-600 ring-1 ring-pink-300 dark:bg-pink-950 dark:text-pink-300 dark:ring-pink-700'
                : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-300'
            }`}
            onClick={() => onShowOnMap?.(house)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 6.75 3 3v13.5l6 3.75 6-3.75 6 3.75V6.75L15 3 9 6.75Zm0 0v13.5M15 3v13.5" />
            </svg>
          </button>
        )}
        <button
          type="button"
          aria-label="More property actions"
          aria-haspopup="menu"
          aria-expanded={actionsMenuOpen}
          title="More property actions"
          className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-500 dark:hover:bg-gray-700 dark:hover:text-gray-200"
          onClick={() => setActionsMenuOpen((open) => !open)}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
        </button>
        {actionsMenuOpen && (
          <div
            role="menu"
            className="absolute right-7 top-9 z-20 w-52 rounded-md border border-gray-200 bg-white p-1 text-left shadow-lg dark:border-gray-600 dark:bg-gray-800"
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-xs text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
              onClick={() => {
                setActionsMenuOpen(false);
                openListingForDetails();
              }}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v6h6M20 20v-6h-6M5.1 15a8 8 0 0 0 13.2 2M18.9 9A8 8 0 0 0 5.7 7" />
              </svg>
              Refresh listing details
            </button>
            {analysis !== null && missing === null && onExport && (
              <button
                type="button"
                role="menuitem"
                data-testid="export-property"
                disabled={exportState === 'exporting'}
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:text-gray-200 dark:hover:bg-gray-700"
                onClick={() => {
                  setActionsMenuOpen(false);
                  void exportProperty();
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2" />
                </svg>
                {exportState === 'exporting' ? 'Exporting…' : 'Export to Excel'}
              </button>
            )}
            <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
              onClick={removeHouse}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 5v5m4-5v5" />
              </svg>
              Remove property
            </button>
          </div>
        )}
        <button
          type="button"
          aria-label={expanded ? 'Collapse house details' : 'Expand house details'}
          aria-expanded={expanded}
          className="rounded p-1 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          onClick={() => {
            setActionsMenuOpen(false);
            setExpanded((isExpanded) => !isExpanded);
            setOpenSection(null);
            onSectionChanged?.(null);
          }}
        >
          <DropdownArrow isOpen={expanded} />
        </button>
      </div>

      {!listingDetailsComplete && (
        <div
          data-testid="basic-listing-details"
          className={`mt-2 flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs dark:border-amber-800 dark:bg-amber-950 ${
            demoTarget === 'listing-details'
              ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800'
              : ''
          }`}
        >
          <span className="text-amber-800 dark:text-amber-200">Basic details</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-300"
            onClick={openListingForDetails}
          >
            Open {SITE_NAMES[house.source ?? 'redfin']} listing to complete
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5h5v5m0-5-9 9M17 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5" />
            </svg>
          </button>
        </div>
      )}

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

          <div className={demoTarget === 'mode'
            ? 'rounded-md ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800'
            : undefined}>
            <ModePicker
              house={house}
              globalParams={globalParams}
              overrides={overrides}
              onPick={pickMode}
            />
          </div>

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
              className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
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
            <div data-testid="verdict-strip" className={`grid grid-cols-3 gap-2 rounded ${demoTarget === 'metrics'
              ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800' : ''}`}>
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
          <div className="mt-1.5 flex items-center justify-end">
            <button
              type="button"
              data-testid="toggle-card-metrics"
              aria-expanded={metricEditorOpen}
              className={`ml-auto text-[11px] hover:underline ${hasCustomCardMetrics
                ? 'font-medium text-violet-600 dark:text-violet-400'
                : 'text-gray-400 dark:text-gray-500'}`}
              onClick={() => setMetricEditorOpen((open) => !open)}
            >
              {hasCustomCardMetrics ? 'Custom metrics' : 'Card metrics'}
            </button>
          </div>
          {exportState === 'error' && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              Export failed. Please try again.
            </p>
          )}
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
              <div key={section.id} className={`flex items-center gap-2 rounded px-1 -mx-1 ${
                (demoTarget === 'rent' && section.id === 'rent')
                || (demoTarget === 'assumptions' && (section.id === 'purchase' || section.id === 'expenses'))
                || (demoTarget === 'analysis-issue' && section.id === analysisIssueSection)
                  ? openSection !== section.id
                    ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-gray-800'
                    : ''
                  : ''}`}>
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
                  data-demo-section={section.id}
                  aria-label={`${section.label} details`}
                  className="text-gray-600 dark:text-gray-300 rounded transition-colors shrink-0"
                  onClick={() => toggleSection(section.id)}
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
