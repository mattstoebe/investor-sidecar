import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SidePanel, { PRIVACY_CONSENT_VERSION } from '../src/App';
import { newDemoGuideState } from '../src/demo-guide';

describe('panel demo mode', () => {
  it('moves active guidance directly beside its property card', async () => {
    const guidedHouse = {
      source: 'zillow', propertyID: '123', address: '123 Example St, Chicago, IL 60614',
      price: '$425,000', beds: '3', baths: '2', sqft: '1,800',
      url: 'https://www.zillow.com/homedetails/123_zpid/', latitude: 41.9, longitude: -87.6,
      details: { propertyType: 'Single Family', enrichedAt: 1234 },
      localParams: { mode: 'rental', sliderValue: 2400 }
    };
    await chrome.storage.local.set({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      storedHouses: [guidedHouse],
      demoGuide: { ...newDemoGuideState(true), activeSubjectKey: 'zillow:123', status: 'in-progress' }
    });

    render(<SidePanel />);

    expect(await screen.findByRole('heading', { name: 'Replace the placeholder assumptions' })).toBeInTheDocument();
    const guide = screen.getByTestId('demo-guide-card');
    const card = screen.getByTestId('house-card');
    expect(guide.nextElementSibling).toBe(card);
  });

  it('outlines the property receiving comps with the page indicator color', async () => {
    const target = {
      source: 'zillow', propertyID: '123', address: '123 Example St, Chicago, IL 60614',
      price: '$425,000', beds: '3', baths: '2', sqft: '1,800',
      url: 'https://www.zillow.com/homedetails/123_zpid/',
      localParams: { mode: 'rental', sliderValue: 2400 }
    };
    const other = { ...target, propertyID: '456', address: '456 Other St, Chicago, IL 60614' };
    await chrome.storage.local.set({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      storedHouses: [target, other],
      demoGuide: newDemoGuideState(false),
      compSession: { kind: 'rent', targetKey: 'zillow:123', subject: target }
    });

    render(<SidePanel />);

    const cards = await screen.findAllByTestId('house-card');
    const targetCard = cards.find((card) => card.dataset.propertyId === '123');
    const otherCard = cards.find((card) => card.dataset.propertyId === '456');
    expect(targetCard).toHaveAttribute('data-comp-targeted', 'true');
    expect(targetCard).toHaveClass('border-[#1E1B4B]', 'ring-[#1E1B4B]');
    expect(otherCard).not.toHaveAttribute('data-comp-targeted');

    await act(async () => {
      await chrome.storage.local.set({ compSession: null });
    });
    await waitFor(() => expect(targetCard).not.toHaveAttribute('data-comp-targeted'));
  });

  it('persists the chosen listing site before opening it', async () => {
    await chrome.storage.local.set({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      demoGuide: newDemoGuideState(true)
    });
    vi.mocked(chrome.storage.local.set).mockClear();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(<SidePanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Zillow' }));

    expect(open).toHaveBeenCalledWith('https://www.zillow.com/chicago-il/', '_blank', 'noopener,noreferrer');
    await waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalledWith({
      demoGuide: expect.objectContaining({
        entrySource: 'zillow',
        status: 'in-progress'
      })
    }));
    expect(screen.getByRole('heading', { name: 'Choose a property on Zillow' })).toBeInTheDocument();
    open.mockRestore();
  });

  it('restarts subject selection when a completed demo is turned back on', async () => {
    await chrome.storage.local.set({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      storedHouses: [{
        source: 'zillow', propertyID: '123', address: '123 Example St, Chicago, IL 60614',
        price: '$425,000', beds: '3', baths: '2', sqft: '1,800',
        url: 'https://www.zillow.com/homedetails/123_zpid/'
      }],
      demoGuide: {
        ...newDemoGuideState(false),
        status: 'complete',
        activeSubjectKey: 'zillow:123',
        completedStepIds: ['assumptions-review', 'rent-evidence', 'rent-review', 'result-review']
      }
    });

    render(<SidePanel />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Demo mode' }));

    expect(await screen.findByRole('heading', { name: 'Choose a property to analyze' })).toBeInTheDocument();
  });

  it('renders the persisted guide above the calculator and remembers being turned off', async () => {
    await chrome.storage.local.set({
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      demoGuide: newDemoGuideState(true)
    });
    vi.mocked(chrome.storage.local.set).mockClear();

    render(<SidePanel />);

    const toggle = await screen.findByRole('switch', { name: 'Demo mode' });
    const feedback = screen.getByRole('link', { name: 'Send feedback' });
    const appearance = screen.getByRole('button', { name: 'Appearance settings' });
    const utilityBar = screen.getByTestId('panel-utility-bar');
    expect(toggle).toBeChecked();
    expect(utilityBar).toContainElement(screen.getByRole('button', { name: 'Export to Excel' }));
    expect(utilityBar).toContainElement(appearance);
    expect(utilityBar).toContainElement(feedback);
    expect(utilityBar).toContainElement(toggle);
    expect(feedback).toHaveAttribute('href', 'https://forms.gle/R8G5ww5FfGGcfUY9A');
    expect(feedback).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('heading', { name: 'Choose a listing site' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Redfin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Zillow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Homes.com' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Global Parameters' }).compareDocumentPosition(screen.getByTestId('demo-guide-card')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('Global Parameters').compareDocumentPosition(toggle))
      .toBe(Node.DOCUMENT_POSITION_PRECEDING);

    fireEvent.click(appearance);
    const appearanceDialog = screen.getByRole('dialog', { name: 'Appearance settings' });
    expect(appearanceDialog).toBeInTheDocument();
    expect(appearanceDialog).toHaveClass('fixed', 'right-3', 'max-w-56');

    fireEvent.click(screen.getByRole('button', { name: 'Global Parameters' }));
    const strategyMetrics = screen.getByRole('button', { name: 'Strategy & metrics' });
    const financing = screen.getByRole('button', { name: 'Financing' });
    expect(strategyMetrics).toHaveAttribute('aria-expanded', 'false');
    expect(financing).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Operating assumptions' })).toHaveAttribute('aria-expanded', 'false');
    expect(strategyMetrics.compareDocumentPosition(financing)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(strategyMetrics);
    expect(screen.getByRole('heading', { name: 'Default strategy' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Metrics on each card' })).toBeInTheDocument();
    expect(screen.queryByText(/Long-term rental:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Buy, renovate, resell:/i)).not.toBeInTheDocument();

    fireEvent.click(toggle);

    await waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalledWith({
      demoGuide: expect.objectContaining({ enabled: false })
    }));
    expect(screen.queryByTestId('demo-guide-card')).not.toBeInTheDocument();
  });
});
