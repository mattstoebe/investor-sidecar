import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { DEMO_COMP_GOAL, demoProgressFor } from './demo-guide';
import type { DemoGuideState, DemoGuideStep, DemoRentEvidence } from './demo-guide';
import type { House } from './types';
import { houseKey } from './keys';
import { SITE_NAMES } from './site-labels';
import type { ListingSource } from './site-labels';

const DEMO_STEP_ORDER: DemoGuideStep[] = [
  'choose-site', 'analyze-property', 'choose-property', 'complete-details', 'choose-strategy',
  'review-assumptions', 'open-rent', 'capture-comps', 'review-rent', 'resolve-analysis',
  'review-results', 'complete'
];

export interface DemoGuideActions {
  toggle(enabled: boolean): void;
  openSite(source: ListingSource): void;
  chooseAnotherSite(): void;
  chooseSubject(key: string): void;
  completeDetails(): void;
  switchToRental(): void;
  openAssumptions(section: 'purchase' | 'expenses'): void;
  confirmAssumptions(): void;
  openRent(): void;
  acceptRentEvidence(): void;
  chooseManualRent(): void;
  confirmRent(): void;
  openAnalysisIssue(): void;
  reviewResult(): void;
  exportResult(): void;
  finish(): void;
  analyzeAnother(): void;
}

function GuideButton({ children, onClick, secondary = false, disabled = false }: {
  children: ReactNode;
  onClick: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${secondary
        ? 'border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-gray-900 dark:text-indigo-300 dark:hover:bg-indigo-950'
        : 'bg-indigo-600 text-white hover:bg-indigo-700'}`}
    >
      {children}
    </button>
  );
}

export default function DemoGuide({
  state,
  step,
  houses,
  subject,
  evidence,
  analysisReason,
  actions
}: {
  state: DemoGuideState;
  step: DemoGuideStep;
  houses: House[];
  subject: House | null;
  evidence: DemoRentEvidence;
  analysisReason: string | null;
  actions: DemoGuideActions;
}) {
  const [subjectChoice, setSubjectChoice] = useState(() => houses.at(-1) ? houseKey(houses.at(-1)!) : '');
  const [reviewStep, setReviewStep] = useState<DemoGuideStep>(step);
  // Once there are saved properties, choosing one is the start of the workflow. The
  // empty-board site picker remains available only until a first property exists.
  const reviewSteps = houses.length > 0
    ? DEMO_STEP_ORDER.filter((candidate) => candidate !== 'choose-site' && candidate !== 'analyze-property')
    : DEMO_STEP_ORDER;
  useEffect(() => {
    if (subjectChoice && houses.some((house) => houseKey(house) === subjectChoice)) return;
    setSubjectChoice(houses.at(-1) ? houseKey(houses.at(-1)!) : '');
  }, [houses, subjectChoice]);
  useEffect(() => setReviewStep(step), [step]);
  useEffect(() => {
    if (!reviewSteps.includes(reviewStep)) setReviewStep(step);
  }, [reviewStep, reviewSteps, step]);

  const reviewIndex = reviewSteps.indexOf(reviewStep);
  const currentStepIndex = reviewSteps.indexOf(step);
  const previousStep = reviewSteps[reviewIndex - 1];
  const nextCandidate = reviewSteps[reviewIndex + 1];
  // Earlier guidance can be reviewed, but navigation must not advance beyond what the
  // product's real state has earned.
  const nextStep = nextCandidate && reviewSteps.indexOf(nextCandidate) <= currentStepIndex
    ? nextCandidate
    : undefined;
  const progress = demoProgressFor(reviewStep);
  const actualProgress = demoProgressFor(step);
  const tasks = [
    'Choose a property',
    'Complete listing details',
    'Set Buy and hold',
    'Review assumptions',
    'Find rent comps',
    'Set the working rent',
    'Review returns',
    'Export or finish'
  ].map((label, index) => {
    const number = index + 1;
    const done = state.status === 'complete'
      ? number < 8
      : actualProgress.current > number;
    return { label, number, done, current: !done && actualProgress.current === number };
  });
  const subjectStreet = subject?.address?.split(',')[0] || 'this property';
  const sourceLabel = subject ? SITE_NAMES[subject.source ?? 'redfin'] : 'the listing site';

  const body = (() => {
    if (reviewStep === 'choose-site') return {
      title: 'Choose a listing site',
      text: 'Open Chicago listings and Sidecar will highlight Analyze.',
      actions: (
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SITE_NAMES) as ListingSource[]).map((source) => (
            <GuideButton key={source} onClick={() => actions.openSite(source)} secondary>
              Open {SITE_NAMES[source]}
            </GuideButton>
          ))}
        </div>
      )
    };
    if (reviewStep === 'analyze-property') {
      const entrySource = state.entrySource ?? 'redfin';
      const entrySite = SITE_NAMES[entrySource];
      return {
        title: `Choose a property on ${entrySite}`,
        text: 'Pick a property, then click the highlighted Analyze button.',
        actions: (
          <div className="flex flex-wrap items-center gap-2">
            <GuideButton onClick={() => actions.openSite(entrySource)}>Open {entrySite} again</GuideButton>
            <button
              type="button"
              className="px-1 text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300"
              onClick={actions.chooseAnotherSite}
            >
              Choose another site
            </button>
          </div>
        )
      };
    }
    if (reviewStep === 'choose-property') return {
      title: 'Choose a property to analyze',
      text: 'Choose a saved property, or add a new one from a listing site.',
      actions: (
        <div className="space-y-2">
          <label className="sr-only" htmlFor="demo-subject">Property for guided analysis</label>
          <select
            id="demo-subject"
            value={subjectChoice}
            onChange={(event) => setSubjectChoice(event.target.value)}
            className="w-full rounded-md border border-indigo-200 bg-white p-2 text-sm text-gray-800 dark:border-indigo-700 dark:bg-gray-900 dark:text-gray-100"
          >
            {houses.slice().reverse().map((house) => (
              <option key={houseKey(house)} value={houseKey(house)}>{house.address || 'Address unavailable'}</option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <GuideButton onClick={() => actions.chooseSubject(subjectChoice)} disabled={!subjectChoice}>
              Start guided analysis
            </GuideButton>
            {(Object.keys(SITE_NAMES) as ListingSource[]).map((source) => (
              <GuideButton key={source} onClick={() => actions.openSite(source)} secondary>
                Add from {SITE_NAMES[source]}
              </GuideButton>
            ))}
          </div>
        </div>
      )
    };
    if (reviewStep === 'complete-details') return {
      title: 'Complete the listing details',
      text: `${subjectStreet} has basic map data. Open ${sourceLabel} to complete it.`,
      actions: <GuideButton onClick={actions.completeDetails}>Open {sourceLabel} listing</GuideButton>
    };
    if (reviewStep === 'choose-strategy') return {
      title: 'Start with Buy and hold',
      text: 'Use Buy and hold to learn rent comps and rental returns.',
      actions: <GuideButton onClick={actions.switchToRental}>Switch to Buy and hold</GuideButton>
    };
    if (reviewStep === 'review-assumptions') return {
      title: 'Replace the placeholder assumptions',
      text: 'Defaults are not recommendations. Review Purchase and Expenses, then enter values you trust.',
      actions: (
        <div className="flex flex-wrap gap-2">
          <GuideButton onClick={() => actions.openAssumptions('purchase')} secondary>Review Purchase</GuideButton>
          <GuideButton onClick={() => actions.openAssumptions('expenses')} secondary>Review Expenses</GuideButton>
          <GuideButton onClick={actions.confirmAssumptions}>Assumptions updated</GuideButton>
        </div>
      )
    };
    if (reviewStep === 'open-rent') return {
      title: 'Build a rent opinion',
      text: 'Open Rent, then use the site buttons under Rent comps.',
      actions: <GuideButton onClick={actions.openRent}>Open Rent</GuideButton>
    };
    if (reviewStep === 'capture-comps') {
      const countText = evidence.compCount === 0
        ? 'No rent comps added yet.'
        : `${evidence.compCount} of ${DEMO_COMP_GOAL} suggested rent comps added.`;
      return {
        title: 'Find similar rentals',
        text: `${countText} Click a highlighted site below, then use its purple Add rent comp buttons.`,
        actions: (
          <div className="flex flex-wrap gap-2">
            <GuideButton onClick={actions.openRent} secondary>Show site buttons</GuideButton>
            {evidence.compCount > 0 && (
              <GuideButton onClick={actions.acceptRentEvidence} secondary>
                Continue with {evidence.compCount}
              </GuideButton>
            )}
            <button type="button" className="px-1 text-xs text-gray-500 hover:underline dark:text-gray-400" onClick={actions.chooseManualRent}>
              Use manual rent
            </button>
          </div>
        )
      };
    }
    if (reviewStep === 'review-rent') {
      const source = evidence.source === 'comp-average'
        ? 'the comp average'
        : evidence.source === 'manual'
          ? 'your manual value'
          : 'the current value';
      return {
        title: 'Check the working rent',
        text: evidence.workingRent > 0
          ? `Using $${evidence.workingRent.toLocaleString()}/mo from ${source}. Editing it makes it manual.`
          : 'Enter the monthly rent you would underwrite.',
        actions: (
          <div className="flex flex-wrap gap-2">
            <GuideButton onClick={actions.openRent} secondary>Show rent controls</GuideButton>
            {evidence.workingRent > 0 && <GuideButton onClick={actions.confirmRent}>Keep rent</GuideButton>}
          </div>
        )
      };
    }
    if (reviewStep === 'resolve-analysis') return {
      title: 'Complete the missing input',
      text: analysisReason || 'Add the missing assumption to calculate returns.',
      actions: <GuideButton onClick={actions.openAnalysisIssue}>Show me where</GuideButton>
    };
    if (reviewStep === 'review-results') return {
      title: 'Read the decision',
      text: 'Review cash flow, cap rate, and DSCR. Use their tooltips if needed.',
      actions: <GuideButton onClick={actions.reviewResult}>I reviewed the result</GuideButton>
    };
    return {
      title: 'Your first analysis is ready',
      text: 'Your assumptions, rent evidence, and returns are ready to export.',
      actions: (
        <div className="flex flex-wrap gap-2">
          <GuideButton onClick={actions.exportResult}>Export to Excel</GuideButton>
          <GuideButton onClick={actions.finish} secondary>Finish demo</GuideButton>
          <GuideButton onClick={actions.analyzeAnother} secondary>Analyze another</GuideButton>
        </div>
      )
    };
  })();

  if (!state.enabled) return null;
  return (
    <section
      data-testid="demo-guide-card"
      className="mb-3 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-left shadow-sm dark:border-indigo-800 dark:bg-indigo-950"
      aria-label="Guided analysis"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-500 dark:text-indigo-300">
          {progress.current} of {progress.total}
        </p>
        <div className="flex items-center gap-1" aria-label="Review demo steps">
          <button type="button" aria-label="Previous demo step" title="Previous step" disabled={!previousStep}
            onClick={() => {
              if (!previousStep) return;
              setReviewStep(previousStep);
            }}
            className="rounded p-1 text-indigo-700 hover:bg-indigo-100 disabled:opacity-35 dark:text-indigo-200 dark:hover:bg-indigo-900">
            ‹
          </button>
          <button type="button" aria-label="Next demo step" title="Next step" disabled={!nextStep}
            onClick={() => {
              if (!nextStep) return;
              setReviewStep(nextStep);
            }}
            className="rounded p-1 text-indigo-700 hover:bg-indigo-100 disabled:opacity-35 dark:text-indigo-200 dark:hover:bg-indigo-900">
            ›
          </button>
        </div>
      </div>
      <h2 className="mt-0.5 text-sm font-semibold text-indigo-950 dark:text-indigo-50">{body.title}</h2>
      <p className="mt-1 text-sm leading-4 text-indigo-900/80 dark:text-indigo-100/80">{body.text}</p>
      <div className="mt-2">{body.actions}</div>
      <details className="mt-2 border-t border-indigo-200/70 pt-1.5 text-xs dark:border-indigo-800">
        <summary className="cursor-pointer select-none font-medium text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-100">
          View all steps
        </summary>
        <ol className="mt-1.5 space-y-0.5" aria-label="Demo tasks">
          {tasks.map((task) => (
            <li key={task.number} className={`flex items-center gap-2 rounded px-2 py-0.5 text-xs ${task.done
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100'
              : task.current
                ? 'bg-white/70 font-semibold text-indigo-950 ring-1 ring-indigo-200 dark:bg-indigo-900/40 dark:text-indigo-50 dark:ring-indigo-700'
                : 'text-indigo-900/55 dark:text-indigo-100/55'}`}>
              <span className="w-3 text-center font-semibold" aria-hidden="true">{task.done ? '✓' : task.number}</span>
              <span>{task.label}</span>
            </li>
          ))}
        </ol>
      </details>
      <p className="sr-only" aria-live="polite">Demo step {progress.current}: {body.title}</p>
    </section>
  );
}
