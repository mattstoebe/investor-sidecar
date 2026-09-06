import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DemoGuide from '../src/DemoGuide';
import { newDemoGuideState } from '../src/demo-guide';
import type { DemoGuideActions } from '../src/DemoGuide';
import type { House } from '../src/types';

const subject: House = {
  source: 'zillow', propertyID: '123', address: '123 Example St, Austin, TX 78701',
  price: '$425,000', beds: '3', baths: '2', sqft: '1,800',
  url: 'https://www.zillow.com/homedetails/123_zpid/', latitude: 30.2, longitude: -97.7,
  details: { propertyType: 'Condo', enrichedAt: 1234 }
};

const actions = (): DemoGuideActions => ({
  toggle: vi.fn(),
  openSite: vi.fn(),
  chooseAnotherSite: vi.fn(),
  chooseSubject: vi.fn(),
  completeDetails: vi.fn(),
  switchToRental: vi.fn(),
  openAssumptions: vi.fn(),
  confirmAssumptions: vi.fn(),
  openRent: vi.fn(),
  acceptRentEvidence: vi.fn(),
  chooseManualRent: vi.fn(),
  confirmRent: vi.fn(),
  openAnalysisIssue: vi.fn(),
  reviewResult: vi.fn(),
  exportResult: vi.fn(),
  finish: vi.fn(),
  analyzeAnother: vi.fn()
});

const evidence = { compCount: 0, workingRent: 0, source: 'unset' as const, unitGroupId: null, unitGroupLabel: null };

describe('DemoGuide', () => {
  it('keeps the full checklist collapsed until the user asks for it', () => {
    render(
      <DemoGuide state={newDemoGuideState(true)} step="review-assumptions" houses={[subject]} subject={subject}
        evidence={evidence} analysisReason={null} actions={actions()} />
    );

    const disclosure = screen.getByText('View all steps').closest('details');
    expect(disclosure).not.toHaveAttribute('open');
    fireEvent.click(screen.getByText('View all steps'));
    expect(disclosure).toHaveAttribute('open');
    expect(screen.getByRole('list', { name: 'Demo tasks' })).toBeInTheDocument();
  });

  it('hides the mission when Demo mode is off', () => {
    const handlers = actions();
    const state = newDemoGuideState(true);
    const { rerender } = render(
      <DemoGuide state={state} step="choose-site" houses={[]} subject={null}
        evidence={evidence} analysisReason={null} actions={handlers} />
    );

    expect(screen.getByTestId('demo-guide-card')).toBeInTheDocument();

    rerender(
      <DemoGuide state={{ ...state, enabled: false }} step="choose-site" houses={[]} subject={null}
        evidence={evidence} analysisReason={null} actions={handlers} />
    );
    expect(screen.queryByTestId('demo-guide-card')).not.toBeInTheDocument();
  });

  it('warns that defaults are placeholders and directs assumption review', () => {
    const handlers = actions();
    render(
      <DemoGuide state={newDemoGuideState(true)} step="review-assumptions" houses={[subject]} subject={subject}
        evidence={evidence} analysisReason={null} actions={handlers} />
    );

    expect(screen.getByText(/Defaults are not recommendations/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review Purchase' }));
    expect(handlers.openAssumptions).toHaveBeenCalledWith('purchase');
    fireEvent.click(screen.getByRole('button', { name: 'Review Expenses' }));
    expect(handlers.openAssumptions).toHaveBeenCalledWith('expenses');
    fireEvent.click(screen.getByRole('button', { name: 'Assumptions updated' }));
    expect(handlers.confirmAssumptions).toHaveBeenCalledOnce();
  });

  it('lets the user choose any supported listing site before guiding Analyze', () => {
    const handlers = actions();
    const state = newDemoGuideState(true);
    const { rerender } = render(
      <DemoGuide state={state} step="choose-site" houses={[]} subject={null}
        evidence={evidence} analysisReason={null} actions={handlers} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Zillow' }));
    expect(handlers.openSite).toHaveBeenCalledWith('zillow');

    rerender(
      <DemoGuide state={{ ...state, entrySource: 'homes' }} step="analyze-property" houses={[]} subject={null}
        evidence={evidence} analysisReason={null} actions={handlers} />
    );
    expect(screen.getByRole('heading', { name: 'Choose a property on Homes.com' })).toBeInTheDocument();
    expect(screen.getByText(/highlighted Analyze button/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Homes.com again' }));
    expect(handlers.openSite).toHaveBeenCalledWith('homes');
    fireEvent.click(screen.getByRole('button', { name: 'Choose another site' }));
    expect(handlers.chooseAnotherSite).toHaveBeenCalledOnce();
  });

  it('guides the comp action and permits continuing after one comp', () => {
    const handlers = actions();
    render(
      <DemoGuide state={newDemoGuideState(true)} step="capture-comps" houses={[subject]} subject={subject}
        evidence={{ ...evidence, compCount: 1, workingRent: 1850, source: 'comp-average' }}
        analysisReason={null} actions={handlers} />
    );

    expect(screen.getByText('5 of 8')).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 suggested rent comps/i)).toBeInTheDocument();
    expect(screen.getByText(/Click a highlighted site below/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show site buttons' }));
    expect(handlers.openRent).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with 1' }));
    expect(handlers.acceptRentEvidence).toHaveBeenCalledOnce();
  });

  it('does not offer to confirm an empty manual rent', () => {
    render(
      <DemoGuide state={newDemoGuideState(true)} step="review-rent" houses={[subject]} subject={subject}
        evidence={evidence} analysisReason={null} actions={actions()} />
    );

    expect(screen.getByText(/Enter the monthly rent/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep rent' })).not.toBeInTheDocument();
  });

  it('requires explicit review before finishing the mission', () => {
    const handlers = actions();
    const { rerender } = render(
      <DemoGuide state={newDemoGuideState(true)} step="review-results" houses={[subject]} subject={subject}
        evidence={{ ...evidence, workingRent: 1850, source: 'manual' }} analysisReason={null} actions={handlers} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'I reviewed the result' }));
    expect(handlers.reviewResult).toHaveBeenCalledOnce();

    rerender(
      <DemoGuide state={{ ...newDemoGuideState(true), status: 'complete' }} step="complete" houses={[subject]} subject={subject}
        evidence={{ ...evidence, workingRent: 1850, source: 'manual' }} analysisReason={null} actions={handlers} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Export to Excel' }));
    expect(handlers.exportResult).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Finish demo' }));
    expect(handlers.finish).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Analyze another' }));
    expect(handlers.analyzeAnother).toHaveBeenCalledOnce();
  });

  it('starts with saved-property selection and offers optional new listings', () => {
    const handlers = actions();
    render(<DemoGuide state={newDemoGuideState(true)} step="choose-property" houses={[subject]} subject={null}
      evidence={evidence} analysisReason={null} actions={handlers} />);

    expect(screen.getByRole('button', { name: 'Start guided analysis' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add from Redfin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add from Zillow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add from Homes.com' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous demo step' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next demo step' })).toBeDisabled();
  });

  it('reviews completed guidance without advancing the real workflow', () => {
    const handlers = actions();
    render(
      <DemoGuide state={newDemoGuideState(true)} step="review-rent" houses={[subject]} subject={subject}
        evidence={{ ...evidence, workingRent: 1850, source: 'manual' }} analysisReason={null}
        actions={handlers} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous demo step' }));
    expect(screen.getByRole('heading', { name: 'Find similar rentals' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next demo step' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next demo step' }));
    expect(screen.getByRole('heading', { name: 'Check the working rent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next demo step' })).toBeDisabled();
  });

  it('explains that a map-added property needs its listing page opened', () => {
    const handlers = actions();
    render(
      <DemoGuide state={newDemoGuideState(true)} step="complete-details" houses={[subject]}
        subject={{ ...subject, details: undefined }} evidence={evidence}
        analysisReason={null} actions={handlers} />
    );

    expect(screen.getByText(/has basic map data/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Zillow listing' }));
    expect(handlers.completeDetails).toHaveBeenCalledOnce();
  });
});
