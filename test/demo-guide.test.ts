import { describe, expect, it } from 'vitest';
import {
  completeDemoStep,
  demoRentEvidenceFor,
  deriveDemoGuideStep,
  migrateDemoGuideState,
  newDemoGuideState,
  selectDemoSubject
} from '../src/demo-guide';
import type { DemoGuideState } from '../src/demo-guide';
import { DEFAULT_GLOBAL_PARAMETERS } from '../src/settings';
import type { House } from '../src/types';

const house = (overrides: Partial<House> = {}): House => ({
  source: 'redfin',
  propertyID: '123',
  address: '123 Example St, Fort Worth, TX 76179',
  price: '$425,000',
  beds: '3',
  baths: '2',
  sqft: '1,800',
  url: 'https://www.redfin.com/home/123',
  latitude: 32.7,
  longitude: -97.3,
  details: { propertyType: 'Single Family', enrichedAt: 1234 },
  ...overrides
});

describe('demo guide state', () => {
  it('defaults missing state as requested and preserves an explicit off preference', () => {
    expect(migrateDemoGuideState(undefined, true).enabled).toBe(true);
    expect(migrateDemoGuideState(undefined, false).enabled).toBe(false);
    expect(migrateDemoGuideState({ enabled: false }, true).enabled).toBe(false);
  });

  it('sanitizes persisted fields instead of trusting malformed guide data', () => {
    expect(migrateDemoGuideState({
      enabled: true,
      status: 'surprise',
      entrySource: 'unknown',
      activeSubjectKey: 5,
      completedStepIds: ['assumptions-review', 'rent-review', 'unknown', 'rent-review'],
      startedAt: 'today'
    })).toEqual(expect.objectContaining({
      enabled: true,
      status: 'not-started',
      entrySource: null,
      activeSubjectKey: null,
      completedStepIds: ['assumptions-review', 'rent-review'],
      startedAt: null
    }));
  });

  it('resets subject-specific progress when another property is selected', () => {
    const prior: DemoGuideState = {
      ...newDemoGuideState(true),
      activeSubjectKey: 'redfin:old',
      completedStepIds: ['rent-evidence', 'rent-review'],
      manualRentPathChosen: true
    };
    const next = selectDemoSubject(prior, 'redfin:123', 100);
    expect(next).toEqual(expect.objectContaining({
      activeSubjectKey: 'redfin:123',
      completedStepIds: [],
      manualRentPathChosen: false,
      status: 'in-progress',
      startedAt: 100
    }));
  });
});

describe('demo guide progression', () => {
  const globals = { ...DEFAULT_GLOBAL_PARAMETERS, propertyTaxRate: 1 };
  const step = (
    state: ReturnType<typeof newDemoGuideState>,
    houses: House[],
    subject: House | null,
    openSection: string | null,
    analysisReady = false
  ) => deriveDemoGuideStep(state, { houses, subject, globalParams: globals, openSection, analysisReady });

  it('walks a rental from capture through evidence, rent review, and result review', () => {
    const subject = house({ localParams: { mode: 'rental', sliderValue: 1800 } });
    let state = selectDemoSubject(newDemoGuideState(true), 'redfin:123');

    expect(step(state, [subject], subject, null)).toBe('review-assumptions');
    state = completeDemoStep(state, 'assumptions-review');
    expect(step(state, [subject], subject, null)).toBe('open-rent');
    expect(step(state, [subject], subject, 'rent')).toBe('capture-comps');

    state = completeDemoStep(state, 'rent-evidence');
    expect(step(state, [subject], subject, 'rent')).toBe('review-rent');

    state = completeDemoStep(state, 'rent-review');
    expect(step(state, [subject], subject, 'rent')).toBe('resolve-analysis');
    expect(step(state, [subject], subject, 'rent', true)).toBe('review-results');

    state = completeDemoStep(state, 'result-review', 500);
    expect(step(state, [subject], subject, 'rent', true)).toBe('complete');
    expect(state.status).toBe('complete');
    expect(state.completedAt).toBe(500);
  });

  it('requires an explicit subject on a populated board and rental strategy for the mission', () => {
    const flip = house({ localParams: { mode: 'flip' } });
    const state = newDemoGuideState(true);
    expect(step(state, [], null, null)).toBe('choose-site');
    expect(step({ ...state, entrySource: 'zillow' }, [], null, null)).toBe('analyze-property');
    expect(step(state, [flip], null, null)).toBe('choose-property');
    expect(step(selectDemoSubject(state, 'redfin:123'), [flip], flip, null)).toBe('choose-strategy');
  });

  it('preserves a supported entry site when migrating persisted guide state', () => {
    expect(migrateDemoGuideState({ enabled: true, entrySource: 'homes' }).entrySource).toBe('homes');
  });

  it('pauses a map-added property until its listing page supplies richer details', () => {
    const basic = house({ details: undefined, localParams: { mode: 'rental' } });
    const state = completeDemoStep(
      selectDemoSubject(newDemoGuideState(true), 'redfin:123'),
      'assumptions-review'
    );

    expect(step(state, [basic], basic, null)).toBe('complete-details');
  });

  it('accepts three comps automatically while allowing an earlier explicit continuation', () => {
    const comps = [1, 2, 3].map((id) => ({
      source: 'redfin' as const,
      propertyID: String(id),
      kind: 'rent' as const,
      address: `${id} Comp St`,
      amount: 1800 + id * 50,
      amountLabel: 'rent' as const,
      beds: '3', baths: '2', sqft: '1700', url: `https://example.com/${id}`, capturedAt: id
    }));
    const subject = house({ localParams: { mode: 'rental', sliderValue: 1850 }, comps });
    const state = completeDemoStep(
      selectDemoSubject(newDemoGuideState(true), 'redfin:123'),
      'assumptions-review'
    );

    expect(step(state, [subject], subject, 'rent')).toBe('review-rent');
  });

  it('counts only the first active unit group for the guided multi-rent branch', () => {
    const subject = house({
      localParams: {
        mode: 'rental',
        unitRent: {
          enabled: true,
          groups: [
            { id: 'first', label: 'First floor', quantity: 1, beds: 2, baths: 1, monthlyRent: 1700, rentValueSource: 'comp-average' },
            { id: 'second', label: 'Second floor', quantity: 1, beds: 1, baths: 1, monthlyRent: 1400 }
          ]
        }
      },
      comps: [
        { source: 'redfin', propertyID: '1', kind: 'rent', unitGroupId: 'first', address: '1 A St', amount: 1700, amountLabel: 'rent', beds: '2', baths: '1', sqft: '900', url: 'https://example.com/1', capturedAt: 1 },
        { source: 'redfin', propertyID: '2', kind: 'rent', unitGroupId: 'second', address: '2 A St', amount: 1400, amountLabel: 'rent', beds: '1', baths: '1', sqft: '700', url: 'https://example.com/2', capturedAt: 2 }
      ]
    });

    expect(demoRentEvidenceFor(subject)).toEqual(expect.objectContaining({
      compCount: 1,
      workingRent: 1700,
      source: 'comp-average',
      unitGroupId: 'first',
      unitGroupLabel: 'First floor'
    }));
  });
});
