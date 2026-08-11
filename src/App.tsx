import { useState, useEffect, useMemo, useCallback } from 'react'
import type { DownPaymentMode } from './analysis';
import { buildWorkbook } from './export';
import type { ExportSheet, FormulaCell, WorkbookCell } from './export';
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
import { SITE_NAMES } from './site-labels';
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
