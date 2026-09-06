import { lazy, Suspense } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import UnitMixEditor from '../UnitMixEditor';
import RentRangeControl from '../RentRangeControl';
import { migrateRentValueSource, rentRangeBounds } from '../rent-values';
import type { RentValueSource } from '../rent-values';
import { grossUnitRent, rentUnitGroupLabel, validateUnitMix } from '../unit-rents';
import type { UnitRentConfig } from '../unit-rents';
import type { Comp, House, RentEstimate } from '../types';
import { CompSearchLinks, CompSummary } from './CompControls';
import type { CompSearchSource } from './CompControls';

const RentChart = lazy(() => import('../RentChart'));

const RENT_SOURCE_LABELS: Record<RentValueSource, string> = {
  unset: 'Rent not set',
  estimate: 'Using captured estimate',
  'comp-average': 'Using comp average',
  manual: 'Manual rent'
};

/** Single- and multi-rent bodies; persistence remains owned by HouseCard. */
export default function RentSection({
  house,
  editingUnitMix,
  setEditingUnitMix,
  unitRent,
  setUnitRent,
  unitRentEnabled,
  sliderValue,
  singleRent,
  modeSelector,
  persistUnitRent,
  findComps,
  updateUnitGroupRent,
  removeComp,
  predictedRent,
  breakEvenRent,
  rentValueSource,
  rentComps,
  setPropertyRent,
  demoHighlighted = false,
  demoUnitGroupId = null
}: {
  house: House;
  editingUnitMix: boolean;
  setEditingUnitMix: (editing: boolean) => void;
  unitRent: UnitRentConfig | null;
  setUnitRent: Dispatch<SetStateAction<UnitRentConfig | null>>;
  unitRentEnabled: boolean;
  sliderValue: number;
  singleRent: number;
  modeSelector: ReactNode;
  persistUnitRent: (next: UnitRentConfig, closeEditor?: boolean) => Promise<void>;
  findComps: (source: CompSearchSource, unitGroupId?: string) => void;
  updateUnitGroupRent: (groupId: string, monthlyRent: number) => void;
  removeComp: (comp: Comp) => void;
  predictedRent: RentEstimate | null;
  breakEvenRent: number | null;
  rentValueSource: RentValueSource;
  rentComps: Comp[];
  setPropertyRent: (amount: number, commitNow?: boolean) => void;
  demoHighlighted?: boolean;
  demoUnitGroupId?: string | null;
}) {
  if (editingUnitMix) {
    return (
      <div className="mt-4 space-y-4 border-l-2 border-gray-200 py-1 pl-4 dark:border-gray-600">
        {modeSelector}
        <UnitMixEditor
          initial={unitRent?.groups ?? []}
          listingBeds={house.beds}
          listingBaths={house.baths}
          currentRent={Number(sliderValue) || 0}
          onCancel={() => setEditingUnitMix(false)}
          onSave={(groups) => { void persistUnitRent({
            enabled: true,
            groups,
            singleRent: (unitRent?.singleRent ?? Number(singleRent)) || 0
          }); }}
        />
      </div>
    );
  }

  if (unitRentEnabled && unitRent) {
    const validation = validateUnitMix(unitRent.groups, house.beds, house.baths);
    return (
      <div className="mt-4 space-y-4 border-l-2 border-gray-200 py-1 pl-4 dark:border-gray-600" data-testid="unit-rent-groups">
        {modeSelector}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Unit rents</p>
            <p className={`mt-0.5 text-xs ${validation.beds.matches && validation.baths.matches
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-amber-700 dark:text-amber-300'}`}
            >
              {validation.beds.matches && validation.baths.matches ? '✓ ' : '⚠ Listing totals differ · '}
              {validation.beds.actual} of {validation.beds.expected ?? '?'} beds · {validation.baths.actual} of {validation.baths.expected ?? '?'} baths
            </p>
          </div>
          <button type="button" data-testid="edit-unit-mix" className="shrink-0 text-xs text-blue-600 hover:underline dark:text-blue-400" onClick={() => setEditingUnitMix(true)}>
            Edit units
          </button>
        </div>

        {unitRent.groups.map((group, index) => {
          const groupLabel = rentUnitGroupLabel(group, index);
          const groupComps = (house.comps ?? []).filter((comp) => comp.kind === 'rent' && comp.unitGroupId === group.id);
          const bounds = rentRangeBounds([group.monthlyRent, ...groupComps.map((comp) => comp.amount)]);
          return (
            <section key={group.id} className="space-y-2 border-t border-gray-200 pt-3 first:border-t-0 first:pt-0 dark:border-gray-700" data-testid={`unit-rent-group-${group.id}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-700 dark:text-gray-200">{groupLabel}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">
                    {group.quantity} × {group.beds} bd / {group.baths} ba · {RENT_SOURCE_LABELS[migrateRentValueSource(group.monthlyRent, group.rentValueSource)]}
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
                    onBlur={() => { if (unitRent) void persistUnitRent(unitRent, false); }}
                  />/mo
                </label>
              </div>

              <div className={`flex flex-wrap items-center justify-between gap-2 rounded px-1 py-1 ${
                demoHighlighted && demoUnitGroupId === group.id
                  ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800'
                  : ''}`}>
                <span className={`text-xs ${demoHighlighted && demoUnitGroupId === group.id
                  ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                  : 'text-gray-400 dark:text-gray-500'}`}>
                  {demoHighlighted && demoUnitGroupId === group.id ? 'Click a site →' : 'Find comps'}
                </span>
                <CompSearchLinks kind="rent" contextLabel={groupLabel}
                  testIdSuffix={`-${group.id}`} demoHighlighted={demoHighlighted && demoUnitGroupId === group.id}
                  onStart={(source) => findComps(source, group.id)} />
              </div>
              <RentRangeControl value={group.monthlyRent} comps={groupComps} bounds={bounds}
                ariaLabel={`${groupLabel} selected rent per unit`} onChange={(amount) => updateUnitGroupRent(group.id, amount)} />
              <CompSummary comps={groupComps} onPick={(amount) => updateUnitGroupRent(group.id, amount)} onRemove={removeComp} defaultStatistic="average" />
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

  const rawValues = {
    min: Number(predictedRent?.min) || 0,
    max: Number(predictedRent?.max) || 0,
    mid: Number(predictedRent?.mid) || 0,
    iqrlow: Number(predictedRent?.iqrlow) || 0,
    iqrhigh: Number(predictedRent?.iqrhigh) || 0
  };
  const chartBounds = rentRangeBounds([
    sliderValue,
    predictedRent?.min,
    predictedRent?.iqrlow,
    predictedRent?.mid,
    predictedRent?.iqrhigh,
    predictedRent?.max,
    ...rentComps.map((comp) => comp.amount)
  ]);
  const clampToBounds = (value: number) => Math.min(chartBounds.max, Math.max(chartBounds.min, value));
  const clampedValues = {
    min: clampToBounds(rawValues.min),
    max: clampToBounds(rawValues.max),
    mid: clampToBounds(rawValues.mid),
    iqrlow: clampToBounds(rawValues.iqrlow),
    iqrhigh: clampToBounds(rawValues.iqrhigh),
    profitability: breakEvenRent !== null ? clampToBounds(breakEvenRent) : null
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
        {modeSelector}
        <p className="text-[11px] text-gray-400 dark:text-gray-500" data-testid="rent-value-source">{RENT_SOURCE_LABELS[rentValueSource]}</p>
      </div>
      <div className="w-full max-w-[600px]">
        <div className={`mb-4 rounded ${demoHighlighted
          ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-xs font-medium uppercase tracking-wide ${demoHighlighted
              ? 'text-indigo-700 dark:text-indigo-300'
              : 'text-gray-400 dark:text-gray-500'}`}>
              {demoHighlighted ? 'Click a site to find rent comps →' : 'Rent comps'}
            </span>
            <CompSearchLinks kind="rent" demoHighlighted={demoHighlighted}
              onStart={(source) => findComps(source)} />
          </div>
          <RentRangeControl value={Number(sliderValue) || null} comps={rentComps} bounds={chartBounds}
            onChange={(amount) => setPropertyRent(amount)} />
          <CompSummary comps={rentComps} onPick={(amount) => setPropertyRent(amount, true)} onRemove={removeComp} defaultStatistic="average" />
        </div>
        {predictedRent && (
          <Suspense fallback={<div className="w-full h-[120px]" aria-hidden="true" />}>
            <RentChart chartBounds={chartBounds} clampedValues={clampedValues} chartTicks={chartTicks} sliderValue={Number(sliderValue) || 0} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
