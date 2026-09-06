import { houseKey } from './keys';
import { resolveMode } from './modes';
import { migrateRentValueSource } from './rent-values';
import { grossUnitRent, rentUnitGroupLabel } from './unit-rents';
import { hasSupplementalListingDetails } from './enrichment';
import type { ListingSource } from './site-labels';
import type { GlobalParameters, House } from './types';

export const DEMO_GUIDE_STORAGE_KEY = 'demoGuide';
export const DEMO_GUIDE_SCHEMA_VERSION = 3;
export const DEMO_COMP_GOAL = 3;

export type DemoGuideStatus = 'not-started' | 'in-progress' | 'complete';
export type DemoGuideStep =
  | 'choose-site'
  | 'analyze-property'
  | 'choose-property'
  | 'complete-details'
  | 'choose-strategy'
  | 'review-assumptions'
  | 'open-rent'
  | 'capture-comps'
  | 'review-rent'
  | 'resolve-analysis'
  | 'review-results'
  | 'complete';

export type DemoCardTarget = 'listing-details' | 'mode' | 'assumptions' | 'rent' | 'rent-comps' | 'analysis-issue' | 'metrics';
export type DemoCompletedStep = 'assumptions-review' | 'rent-evidence' | 'rent-review' | 'result-review';

export interface DemoGuideState {
  schemaVersion: 3;
  enabled: boolean;
  status: DemoGuideStatus;
  entrySource: ListingSource | null;
  activeSubjectKey: string | null;
  completedStepIds: DemoCompletedStep[];
  manualRentPathChosen: boolean;
  startedAt: number | null;
  completedAt: number | null;
}

export interface DemoRentEvidence {
  compCount: number;
  workingRent: number;
  source: ReturnType<typeof migrateRentValueSource>;
  unitGroupId: string | null;
  unitGroupLabel: string | null;
}

export interface DemoGuideContext {
  houses: House[];
  subject: House | null;
  globalParams: GlobalParameters;
  openSection: string | null;
  analysisReady: boolean;
}

export const newDemoGuideState = (enabled = true): DemoGuideState => ({
  schemaVersion: DEMO_GUIDE_SCHEMA_VERSION,
  enabled,
  status: 'not-started',
  entrySource: null,
  activeSubjectKey: null,
  completedStepIds: [],
  manualRentPathChosen: false,
  startedAt: null,
  completedAt: null
});

export function migrateDemoGuideState(value: unknown, enabledWhenMissing = true): DemoGuideState {
  if (!value || typeof value !== 'object') return newDemoGuideState(enabledWhenMissing);
  const stored = value as Partial<DemoGuideState>;
  const completed = Array.isArray(stored.completedStepIds)
    ? stored.completedStepIds.filter((step): step is DemoCompletedStep =>
      step === 'assumptions-review' || step === 'rent-evidence'
      || step === 'rent-review' || step === 'result-review')
    : [];
  const status: DemoGuideStatus = stored.status === 'complete'
    ? 'complete'
    : stored.status === 'in-progress'
      ? 'in-progress'
      : 'not-started';
  const entrySource: ListingSource | null = stored.entrySource === 'redfin'
    || stored.entrySource === 'zillow'
    || stored.entrySource === 'homes'
    ? stored.entrySource
    : null;
  return {
    schemaVersion: DEMO_GUIDE_SCHEMA_VERSION,
    enabled: typeof stored.enabled === 'boolean' ? stored.enabled : enabledWhenMissing,
    status,
    entrySource,
    activeSubjectKey: typeof stored.activeSubjectKey === 'string' ? stored.activeSubjectKey : null,
    completedStepIds: [...new Set(completed)],
    manualRentPathChosen: Boolean(stored.manualRentPathChosen),
    startedAt: typeof stored.startedAt === 'number' && Number.isFinite(stored.startedAt)
      ? stored.startedAt : null,
    completedAt: typeof stored.completedAt === 'number' && Number.isFinite(stored.completedAt)
      ? stored.completedAt : null
  };
}

export function selectDemoSubject(state: DemoGuideState, key: string, now = Date.now()): DemoGuideState {
  return {
    ...state,
    enabled: true,
    status: 'in-progress',
    activeSubjectKey: key,
    completedStepIds: [],
    manualRentPathChosen: false,
    startedAt: now,
    completedAt: null
  };
}

export function completeDemoStep(
  state: DemoGuideState,
  step: DemoCompletedStep,
  now = Date.now()
): DemoGuideState {
  const completedStepIds = state.completedStepIds.includes(step)
    ? state.completedStepIds
    : [...state.completedStepIds, step];
  if (step !== 'result-review') return { ...state, completedStepIds };
  return {
    ...state,
    status: 'complete',
    completedStepIds,
    completedAt: now
  };
}

export function demoSubjectFor(houses: House[], state: DemoGuideState): House | null {
  if (!state.activeSubjectKey) return null;
  return houses.find((house) => houseKey(house) === state.activeSubjectKey) ?? null;
}

export function demoRentEvidenceFor(house: House | null): DemoRentEvidence {
  if (!house) {
    return { compCount: 0, workingRent: 0, source: 'unset', unitGroupId: null, unitGroupLabel: null };
  }
  const unitRent = house.localParams?.unitRent;
  if (unitRent?.enabled && unitRent.groups.length > 0) {
    const group = unitRent.groups[0];
    return {
      compCount: (house.comps ?? []).filter((comp) =>
        comp.kind === 'rent' && comp.unitGroupId === group.id).length,
      workingRent: Number(group.monthlyRent) || 0,
      source: migrateRentValueSource(group.monthlyRent, group.rentValueSource),
      unitGroupId: group.id,
      unitGroupLabel: rentUnitGroupLabel(group, 0)
    };
  }
  const workingRent = Number(house.localParams?.sliderValue) || 0;
  return {
    compCount: (house.comps ?? []).filter((comp) => comp.kind === 'rent' && !comp.unitGroupId).length,
    workingRent,
    source: migrateRentValueSource(workingRent, house.localParams?.rentValueSource),
    unitGroupId: null,
    unitGroupLabel: null
  };
}

export function demoGrossRentFor(house: House | null): number {
  if (!house) return 0;
  const unitRent = house.localParams?.unitRent;
  return unitRent?.enabled ? grossUnitRent(unitRent.groups) : Number(house.localParams?.sliderValue) || 0;
}

export function deriveDemoGuideStep(state: DemoGuideState, context: DemoGuideContext): DemoGuideStep {
  if (state.status === 'complete' || state.completedStepIds.includes('result-review')) return 'complete';
  if (context.houses.length === 0) return state.entrySource ? 'analyze-property' : 'choose-site';
  if (!context.subject) return 'choose-property';
  if (!hasSupplementalListingDetails(context.subject)) return 'complete-details';

  const mode = resolveMode(context.subject.localParams?.mode ?? null, context.globalParams.mode).value;
  if (mode !== 'rental') return 'choose-strategy';
  if (!state.completedStepIds.includes('assumptions-review')) return 'review-assumptions';

  const evidence = demoRentEvidenceFor(context.subject);
  const evidenceAccepted = state.manualRentPathChosen
    || state.completedStepIds.includes('rent-evidence')
    || evidence.compCount >= DEMO_COMP_GOAL;
  if (!evidenceAccepted) {
    return context.openSection === 'rent' ? 'capture-comps' : 'open-rent';
  }
  if (!state.completedStepIds.includes('rent-review')) return 'review-rent';
  if (!context.analysisReady) return 'resolve-analysis';
  return 'review-results';
}

export function demoProgressFor(step: DemoGuideStep): { current: number; total: number } {
  if (step === 'choose-site') return { current: 1, total: 8 };
  if (step === 'analyze-property' || step === 'choose-property') return { current: 1, total: 8 };
  if (step === 'complete-details') return { current: 2, total: 8 };
  if (step === 'choose-strategy') return { current: 3, total: 8 };
  if (step === 'review-assumptions') return { current: 4, total: 8 };
  if (step === 'open-rent' || step === 'capture-comps') return { current: 5, total: 8 };
  if (step === 'review-rent') return { current: 6, total: 8 };
  if (step === 'resolve-analysis' || step === 'review-results') return { current: 7, total: 8 };
  return { current: 8, total: 8 };
}
