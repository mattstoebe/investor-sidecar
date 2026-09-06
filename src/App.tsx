import { Fragment, useState, useEffect, useMemo, useCallback, useRef } from 'react'
import type { ReactNode } from 'react';
import {
  HiOutlineChatBubbleBottomCenterText,
  HiOutlineMoon,
  HiOutlineSun,
  HiOutlineSwatch
} from 'react-icons/hi2';
import type { DownPaymentMode } from './analysis';
import { downloadAnalysisReport } from './download-report';
import { enrichmentTabRequest } from './enrichment';
import {
  EMPTY_PROPERTY_TAX_BASELINES,
  loadPropertyTaxBaselines,
  propertyTaxBaselineFor
} from './property-tax-baselines';
import type { PropertyTaxBaselines } from './property-tax-baselines';
import {
  METRICS,
} from './metrics';
import type { MetricKey } from './metrics';
import {
  MODES, resolveMode, hasMultipleModes, MODE_IDS,
  analyzeStoredHouse, storedOverrides, missingRequirement
} from './modes';
import { GlobalNumberField } from './fields';
import {
  cardMetricsFor,
  DEFAULT_GLOBAL_PARAMETERS,
  migrateGlobalParams
} from './settings';
import MetricSelects from './card/MetricSelects';
import HouseCard from './card/HouseCard';
import DemoGuide from './DemoGuide';
import type { DemoGuideActions } from './DemoGuide';
import {
  DEMO_GUIDE_STORAGE_KEY,
  completeDemoStep,
  demoRentEvidenceFor,
  demoSubjectFor,
  deriveDemoGuideStep,
  migrateDemoGuideState,
  newDemoGuideState,
  selectDemoSubject
} from './demo-guide';
import type { DemoCardTarget, DemoGuideState } from './demo-guide';
import { SITE_NAMES, SITE_START_URLS } from './site-labels';
import type { ListingSource } from './site-labels';
import { houseKey } from './keys';
import type {
  GlobalParameters,
  House,
  PanelFontSize,
  SortOrder
} from './types';

export type { RentUnitGroup, UnitRentConfig } from './unit-rents';
export type {
  Comp,
  GlobalParameters,
  House,
  ListingDetails,
  ListingTaxDetails,
  PanelFontSize,
  RentEstimate,
  SortOrder,
  StoredLocalParams,
  TaxHistoryEntry
} from './types';
export {
  CURRENT_PARAMS_VERSION,
  DEFAULT_GLOBAL_PARAMETERS,
  migrateGlobalParams
} from './settings';
export { houseKey } from './keys';
export { default as HouseCard } from './card/HouseCard';

const PANEL_FONT_PIXELS: Record<PanelFontSize, number> = {
  compact: 14,
  standard: 16,
  large: 18
};

export const PRIVACY_CONSENT_VERSION = 1;
const PRIVACY_CONSENT_KEY = 'privacyConsentVersion';
const PRIVACY_POLICY_URL = 'https://mattstoebe.github.io/investor-sidecar/PRIVACY';
const EMPTY_TAX_BASELINES: PropertyTaxBaselines = EMPTY_PROPERTY_TAX_BASELINES;

type MapVisibilityState = { defaultVisible: boolean; exceptions: string[] };

const houseHasMapCoordinates = (house: Pick<House, 'latitude' | 'longitude'>) =>
  Number.isFinite(house.latitude) && Number.isFinite(house.longitude);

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

/** Default board order before a metric sort is selected. */
export const NEWEST_FIRST_LABEL = 'Newest first';

/** The metric a sort order ranks by, or null for houses that don't compute a real value for it (they sink to the bottom). */
function sortMetric(
  house: House,
  order: SortOrder,
  globalParams: GlobalParameters,
  taxBaselines: PropertyTaxBaselines
): number | null {
  if (order === 'newest') return null;

  // Through the mode seam, so a house saved under a different mode is ranked by that mode's
  // arithmetic rather than always as a rental.
  const result = analyzeStoredHouse(
    house,
    globalParams,
    propertyTaxBaselineFor(house.address, taxBaselines)
  );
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

export function sortHouses(
  houses: House[],
  order: SortOrder,
  globalParams: GlobalParameters,
  taxBaselines: PropertyTaxBaselines = EMPTY_TAX_BASELINES
): House[] {
  const newestFirst = [...houses].reverse();
  if (order === 'newest') return newestFirst;

  // Houses without a computable value for this metric sink to the bottom rather
  // than being hidden -- a saved house should never disappear from the list.
  return newestFirst
    .map((house) => ({ house, value: sortMetric(house, order, globalParams, taxBaselines) }))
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
  const [taxBaselines, setTaxBaselines] = useState<PropertyTaxBaselines>(EMPTY_TAX_BASELINES);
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
  /** The property receiving comps in the current browser session. This is persistent until
   *  Done is clicked, unlike the short purple map-focus flash above. */
  const [activeCompTargetKey, setActiveCompTargetKey] = useState<string | null>(null);
  /** How many saved-with-coordinates houses are currently pinned on the visible map, from
   *  the content script's own reconciliation -- null until one ever reports in. */
  const [mapStatus, setMapStatus] = useState<{ shown: number; total: number; missing: number } | null>(null);
  const [demoGuide, setDemoGuide] = useState<DemoGuideState | null>(null);
  const [demoOpenSection, setDemoOpenSection] = useState<string | null>(null);
  const [demoSectionRequest, setDemoSectionRequest] = useState<{
    id: number;
    section: string;
  } | null>(null);
  const lastPositionedDemoSubject = useRef<string | null>(null);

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
    let active = true;
    loadPropertyTaxBaselines()
      .then((loaded) => { if (active) setTaxBaselines(loaded); })
      .catch((error) => console.error('Could not load property-tax underwriting baselines:', error));

    const loadData = async () => {
      try {
        const result = await chrome.storage.local.get([
          'storedHouses', 'globalParams', 'mapVisibility', 'showHousesOnMap', 'sidecarNotices',
          DEMO_GUIDE_STORAGE_KEY, 'compSession'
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
        // The worker initializes clean installs on and upgrades off. Missing here is a
        // conservative off so a panel racing an update cannot accidentally opt someone in.
        setDemoGuide(migrateDemoGuideState(result[DEMO_GUIDE_STORAGE_KEY], false));
        const storedCompTarget = (result.compSession as { targetKey?: unknown } | undefined)?.targetKey;
        setActiveCompTargetKey(typeof storedCompTarget === 'string' ? storedCompTarget : null);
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

    const storageListener = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName !== 'local' || !changes.compSession) return;
      const targetKey = (changes.compSession.newValue as { targetKey?: unknown } | undefined)?.targetKey;
      setActiveCompTargetKey(typeof targetKey === 'string' ? targetKey : null);
    };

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
    chrome.storage.onChanged.addListener(storageListener);
    return () => {
      active = false;
      chrome.runtime.onMessage.removeListener(messageListener);
      chrome.storage.onChanged.removeListener(storageListener);
    };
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

  useEffect(() => {
    if (!demoGuide) return;
    chrome.storage.local.set({ [DEMO_GUIDE_STORAGE_KEY]: demoGuide });
  }, [demoGuide]);

  // A first capture has only one possible subject, so let the real save complete the site handoff.
  // A fresh restart remains an explicit choice, even when only one house is saved.
  useEffect(() => {
    if (!demoGuide?.enabled || demoGuide.status !== 'in-progress'
        || demoGuide.activeSubjectKey || houses.length !== 1) return;
    setDemoGuide((current) => current
      ? selectDemoSubject(current, houseKey(houses[0]))
      : current);
  }, [demoGuide?.activeSubjectKey, demoGuide?.enabled, demoGuide?.status, houses]);

  useEffect(() => {
    if (!demoGuide?.activeSubjectKey) return;
    if (houses.some((house) => houseKey(house) === demoGuide.activeSubjectKey)) return;
    setDemoOpenSection(null);
    setDemoGuide((current) => current ? {
      ...current,
      activeSubjectKey: null,
      completedStepIds: [],
      manualRentPathChosen: false,
      status: 'in-progress',
      completedAt: null
    } : current);
  }, [demoGuide?.activeSubjectKey, houses]);

  const highlightMapHouse = useCallback((key: string | null) => {
    chrome.runtime.sendMessage({ action: 'highlightMapHouse', key }).catch(() => {});
  }, []);

  const mapExceptions = useMemo(() => new Set(mapVisibility.exceptions), [mapVisibility.exceptions]);
  const houseIsVisible = useCallback((house: House) => {
    const excepted = mapExceptions.has(houseKey(house));
    return excepted ? !mapVisibility.defaultVisible : mapVisibility.defaultVisible;
  }, [mapExceptions, mapVisibility.defaultVisible]);
  const visibleHouseCount = houses.filter(houseIsVisible).length;

  const demoSubject = useMemo(
    () => demoGuide ? demoSubjectFor(houses, demoGuide) : null,
    [demoGuide, houses]
  );
  useEffect(() => {
    const key = demoGuide?.enabled ? demoGuide.activeSubjectKey : null;
    if (!key) {
      lastPositionedDemoSubject.current = null;
      return;
    }
    if (key === lastPositionedDemoSubject.current) return;
    lastPositionedDemoSubject.current = key;
    const guide = document.querySelector<HTMLElement>('[data-testid="demo-guide-card"]');
    guide?.scrollIntoView?.({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center'
    });
  }, [demoGuide?.activeSubjectKey, demoGuide?.enabled]);
  const demoEvidence = useMemo(() => demoRentEvidenceFor(demoSubject), [demoSubject]);
  const demoAnalysis = useMemo(() => {
    if (!demoSubject) return { ready: false, reason: null as string | null };
    const mode = resolveMode(demoSubject.localParams?.mode ?? null, globalParams.mode).value;
    const missing = missingRequirement(mode, storedOverrides(demoSubject));
    if (missing) {
      return {
        ready: false,
        reason: missing === 'monthlyRent'
          ? 'Enter the working monthly rent before calculating returns.'
          : missing === 'arv'
            ? 'Enter an after-repair value before calculating returns.'
            : 'Enter the remaining required input before calculating returns.'
      };
    }
    const result = analyzeStoredHouse(
      demoSubject,
      globalParams,
      propertyTaxBaselineFor(demoSubject.address, taxBaselines)
    );
    return result.ok ? { ready: true, reason: null } : { ready: false, reason: result.reason };
  }, [demoSubject, globalParams, taxBaselines]);
  const derivedDemoStep = demoGuide ? deriveDemoGuideStep(demoGuide, {
    houses,
    subject: demoSubject,
    globalParams,
    openSection: demoOpenSection,
    analysisReady: demoAnalysis.ready
  }) : null;
  const demoStep = derivedDemoStep;
  const demoTarget: DemoCardTarget | null = !demoGuide?.enabled || !demoStep
    ? null
    : demoStep === 'complete-details'
      ? 'listing-details'
      : demoStep === 'choose-strategy'
      ? 'mode'
      : demoStep === 'review-assumptions'
        ? 'assumptions'
      : demoStep === 'open-rent' || demoStep === 'review-rent'
        ? 'rent'
        : demoStep === 'capture-comps'
          ? 'rent-comps'
          : demoStep === 'resolve-analysis'
            ? 'analysis-issue'
            : demoStep === 'review-results'
              ? 'metrics'
              : null;

  const requestDemoSection = useCallback((section: string) => {
    setDemoSectionRequest((current) => ({ id: (current?.id ?? 0) + 1, section }));
  }, []);

  const chooseDemoSubject = useCallback((key: string) => {
    setDemoOpenSection(null);
    setDemoSectionRequest(null);
    setDemoGuide((current) => current ? selectDemoSubject(current, key) : current);
  }, []);

  const openDemoSite = useCallback((source: ListingSource) => {
    if (!demoGuide) return;
    const next: DemoGuideState = {
      ...demoGuide,
      entrySource: source,
      status: 'in-progress',
      startedAt: demoGuide.startedAt ?? Date.now()
    };
    setDemoGuide(next);
    // Start persistence before opening the tab so its content script sees the chosen source.
    void chrome.storage.local.set({ [DEMO_GUIDE_STORAGE_KEY]: next });
    window.open(SITE_START_URLS[source], '_blank', 'noopener,noreferrer');
  }, [demoGuide]);

  const chooseAnotherDemoSite = useCallback(() => {
    setDemoGuide((current) => current ? { ...current, entrySource: null } : current);
  }, []);

  const exportSingleHouse = useCallback(
    (house: House) => downloadAnalysisReport([house], globalParams, house.address),
    [globalParams]
  );

  const demoActions = useMemo<DemoGuideActions>(() => ({
    toggle: (enabled) => {
      if (enabled) {
        setDemoOpenSection(null);
        setDemoSectionRequest(null);
      }
      setDemoGuide((current) => {
        if (!current) return current;
        // Finishing is a clean boundary. Turning the switch back on starts a fresh
        // walkthrough at subject selection instead of silently resuming the old house.
        if (enabled && current.status === 'complete') return newDemoGuideState(true);
        return { ...current, enabled };
      });
    },
    openSite: openDemoSite,
    chooseAnotherSite: chooseAnotherDemoSite,
    chooseSubject: chooseDemoSubject,
    completeDetails: () => {
      if (!demoSubject) return;
      const request = enrichmentTabRequest(demoSubject.url, demoSubject.source, demoSubject.propertyID);
      if (request) chrome.runtime.sendMessage(request, () => { void chrome.runtime.lastError; });
      else window.open(demoSubject.url, '_blank');
    },
    switchToRental: () => {
      if (!demoSubject) return;
      chrome.runtime.sendMessage({
        action: 'updateLocalParams',
        propertyID: demoSubject.propertyID,
        source: demoSubject.source,
        writer: 'demo-guide',
        localParams: { mode: 'rental' }
      }).catch(() => {});
    },
    openAssumptions: (section) => requestDemoSection(section),
    confirmAssumptions: () => setDemoGuide((current) => current
      ? completeDemoStep(current, 'assumptions-review') : current),
    openRent: () => requestDemoSection('rent'),
    acceptRentEvidence: () => setDemoGuide((current) => current
      ? completeDemoStep(current, 'rent-evidence') : current),
    chooseManualRent: () => {
      setDemoGuide((current) => current ? {
        ...completeDemoStep(current, 'rent-evidence'),
        manualRentPathChosen: true
      } : current);
      requestDemoSection('rent');
    },
    confirmRent: () => {
      if (demoEvidence.workingRent <= 0) return;
      setDemoGuide((current) => current ? completeDemoStep(current, 'rent-review') : current);
    },
    openAnalysisIssue: () => {
      const issue = demoAnalysis.reason?.toLowerCase() ?? '';
      requestDemoSection(issue.includes('tax') ? 'expenses' : issue.includes('rent') ? 'rent' : 'purchase');
    },
    reviewResult: () => setDemoGuide((current) => current
      ? completeDemoStep(current, 'result-review') : current),
    exportResult: () => {
      if (demoSubject) void exportSingleHouse(demoSubject);
    },
    finish: () => setDemoGuide((current) => current ? { ...current, enabled: false } : current),
    analyzeAnother: () => {
      setDemoOpenSection(null);
      setDemoSectionRequest(null);
      setDemoGuide(() => ({
        ...newDemoGuideState(true),
        status: 'in-progress'
      }));
    }
  }), [chooseAnotherDemoSite, chooseDemoSubject, demoAnalysis.reason,
    demoEvidence.workingRent, demoSubject, exportSingleHouse, openDemoSite, requestDemoSection]);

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

  const demoGuideCard = demoGuide && demoStep ? (
    <DemoGuide
      state={demoGuide}
      step={demoStep}
      houses={houses}
      subject={demoSubject}
      evidence={demoEvidence}
      analysisReason={demoAnalysis.reason}
      actions={demoActions}
    />
  ) : null;

  return (
    <div className={`min-h-screen p-3 sm:p-4 ${globalParams.isDarkMode ? 'dark bg-gray-900' : 'bg-gray-100'}`}>
      <Title
        demoGuide={demoGuide}
        onDemoToggle={demoActions.toggle}
        parameters={globalParams}
        setParameters={setGlobalParams}
      />
      <ParametersSelector 
        parameters={globalParams} 
        setParameters={setGlobalParams}
      />
      {!demoSubject && demoGuideCard}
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
          sortHouses(houses, sortOrder, globalParams, taxBaselines).map(house => {
            const isDemoSubject = Boolean(demoSubject && houseKey(house) === houseKey(demoSubject));
            return (
            <Fragment key={houseKey(house)}>
              {isDemoSubject && demoGuideCard}
              <HouseCard
              house={house}
              globalParams={globalParams}
              taxBaseline={propertyTaxBaselineFor(house.address, taxBaselines)}
              onRemoved={(address) => setToast(`Removed ${address}`)}
              onModeChanged={(label) => setToast(`Switched to ${label}`)}
              onShowOnMap={toggleHouseOnMap}
              onMapHighlight={highlightMapHouse}
              onExport={exportSingleHouse}
              mapVisible={houseIsVisible(house)}
              highlighted={highlightedHouseKey === houseKey(house)}
              compTargeted={activeCompTargetKey === houseKey(house)}
              demoTarget={demoGuide?.enabled && isDemoSubject
                ? demoTarget : null}
              demoSectionRequest={demoGuide?.enabled && isDemoSubject
                ? demoSectionRequest : null}
              onSectionChanged={(section) => {
                if (demoSubject && houseKey(house) === houseKey(demoSubject)) setDemoOpenSection(section);
              }}
              />
            </Fragment>
            );
          })
        ) : (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            No properties yet. Add one from a supported listing to begin your analysis.
          </p>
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

export function AppearanceMenu({ parameters, setParameters }: {
  parameters: GlobalParameters;
  setParameters: (params: GlobalParameters) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuTop, setMenuTop] = useState(0);
  useEffect(() => {
    if (!isOpen) return;
    const positionBelowTrigger = () => {
      const bottom = triggerRef.current?.getBoundingClientRect().bottom ?? 0;
      setMenuTop(bottom + 8);
    };
    const dismissOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    positionBelowTrigger();
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissWithEscape);
    window.addEventListener('resize', positionBelowTrigger);
    document.addEventListener('scroll', positionBelowTrigger, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissWithEscape);
      window.removeEventListener('resize', positionBelowTrigger);
      document.removeEventListener('scroll', positionBelowTrigger, true);
    };
  }, [isOpen]);
  return (
    <div ref={menuRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Appearance settings"
        title="Appearance settings"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="rounded-md p-1 text-gray-500 transition-colors hover:bg-indigo-50 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-gray-400 dark:hover:bg-indigo-950 dark:hover:text-indigo-300"
      >
        <HiOutlineSwatch aria-hidden="true" className="h-4 w-4" />
      </button>
      {isOpen && (
        <div
          role="dialog"
          aria-label="Appearance settings"
          style={{ top: menuTop }}
          className="fixed right-3 z-50 w-[calc(100vw-1.5rem)] max-w-56 rounded-lg border border-gray-200 bg-white p-3 text-left shadow-lg dark:border-gray-700 dark:bg-gray-800"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Theme</span>
            <button
              type="button"
              aria-label={parameters.isDarkMode ? 'Use light theme' : 'Use dark theme'}
              aria-pressed={parameters.isDarkMode}
              onClick={() => setParameters({ ...parameters, isDarkMode: !parameters.isDarkMode })}
              className="rounded-md border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
            >
              {parameters.isDarkMode
                ? <HiOutlineSun aria-hidden="true" className="h-5 w-5" />
                : <HiOutlineMoon aria-hidden="true" className="h-5 w-5" />}
            </button>
          </div>
          <span className="mb-2 mt-3 block text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
            Text size
          </span>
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
      )}
    </div>
  );
}

function Title({ demoGuide, onDemoToggle, parameters, setParameters }: {
  demoGuide: DemoGuideState | null;
  onDemoToggle: (enabled: boolean) => void;
  parameters: GlobalParameters;
  setParameters: (params: GlobalParameters) => void;
}) {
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

        await downloadAnalysisReport(houses, globalParams);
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
    <header className="mb-3">
      <h1 className="mb-1.5 text-center text-xl font-bold leading-tight text-gray-900 dark:text-white">Investor Sidecar</h1>
      <div data-testid="panel-utility-bar" className="flex items-center justify-between gap-2">
        <button
          onClick={exportToExcel}
          disabled={exportState === 'exporting'}
          className="whitespace-nowrap rounded-md bg-green-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {exportState === 'exporting' ? 'Exporting…' : 'Export to Excel'}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <AppearanceMenu parameters={parameters} setParameters={setParameters} />
          <a
            href="https://forms.gle/R8G5ww5FfGGcfUY9A"
            target="_blank"
            rel="noreferrer"
            aria-label="Send feedback"
            title="Send feedback"
            className="rounded-md p-1 text-gray-500 transition-colors hover:bg-indigo-50 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-gray-400 dark:hover:bg-indigo-950 dark:hover:text-indigo-300"
          >
            <HiOutlineChatBubbleBottomCenterText aria-hidden="true" className="h-4 w-4" />
          </a>
          {demoGuide && (
            <label htmlFor="demo-mode-switch" className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-gray-600 dark:text-gray-300">
              <span>Demo<span className="sr-only"> mode</span></span>
              <input
                id="demo-mode-switch"
                type="checkbox"
                role="switch"
                aria-label="Demo mode"
                checked={demoGuide.enabled}
                onChange={() => onDemoToggle(!demoGuide.enabled)}
                className="relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-4 before:w-4 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-indigo-600 checked:before:translate-x-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:bg-gray-600 dark:checked:bg-indigo-500 dark:focus-visible:ring-offset-gray-900"
              />
            </label>
          )}
        </div>
      </div>
      {exportState === 'error' && (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400">
          Export failed. Check the browser console for details and try again.
        </p>
      )}
    </header>
  );
}

function ParameterCategory({ id, title, children }: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const contentId = `global-category-${id}`;
  return (
    <section className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <button
        type="button"
        data-testid={`global-category-${id}-toggle`}
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={() => setIsOpen((open) => !open)}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700"
      >
        <span>{title}</span>
        <svg
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 transform transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      <div id={contentId} className={isOpen ? 'border-t border-gray-200 p-3 dark:border-gray-700' : 'hidden'}>
        {children}
      </div>
    </section>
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
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((expanded) => !expanded)}
        className="flex w-full cursor-pointer items-center justify-between text-left"
      >
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Global Parameters</h2>
        <svg
          aria-hidden="true"
          className={`h-6 w-6 transform text-black transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''} dark:text-gray-200`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div className={`mt-4 space-y-3 transition-all duration-200 ${isExpanded ? 'block' : 'hidden'}`}>
        <p className="text-xs text-gray-500 dark:text-gray-400 -mt-1">
          These are your defaults. Every house inherits them until its own Purchase or Expenses dropdown overrides a specific field.
        </p>

        <ParameterCategory id="strategy-metrics" title="Strategy & metrics">
          {/* Strategy changes which metrics are available, so the two controls live in one
              decision area and update together instead of being separated by assumptions. */}
          {hasMultipleModes && (
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Default strategy
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {MODE_IDS.map((id) => {
                  const selected = parameters.mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`global-mode-${id}`}
                      aria-pressed={selected}
                      className={`rounded-lg border px-2 py-2.5 text-center transition-colors ${
                        selected
                          ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950'
                          : 'border-gray-300 bg-white hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700'
                      }`}
                      onClick={() => setParameters({ ...parameters, mode: id })}
                    >
                      <span className={`block text-xs font-medium ${
                        selected ? 'text-blue-900 dark:text-blue-100' : 'text-gray-800 dark:text-gray-200'
                      }`}>
                        {MODES[id].label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                Applies to every house that hasn't chosen its own.
              </p>
            </div>
          )}

          <div className={hasMultipleModes ? 'mt-4 border-t border-gray-200 pt-4 dark:border-gray-700' : undefined}>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Metrics on each card
            </h3>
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
        </ParameterCategory>

        <ParameterCategory id="financing" title="Financing">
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
            <GlobalNumberField id="closingCostRateInput" label="Closing costs" value={parameters.closingCostRate} max={20}
              onChange={(v) => setParameters({ ...parameters, closingCostRate: v ?? 0 })} />
          </div>
        </ParameterCategory>

        <ParameterCategory id="operating" title="Operating assumptions">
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
          </div>
        </ParameterCategory>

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
