import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HouseCard, DEFAULT_GLOBAL_PARAMETERS } from '../src/App';
import type { House, GlobalParameters, Comp } from '../src/App';
import type { MetricKey } from '../src/metrics';

const globalParams: GlobalParameters = { ...DEFAULT_GLOBAL_PARAMETERS, propertyTaxRate: 1 };

const house = (overrides: Partial<House> = {}): House => ({
  address: '123 Example St, Fort Worth, TX 76179',
  price: '$425,000',
  beds: '3',
  baths: '2',
  sqft: '1800',
  propertyID: '12345',
  url: 'https://www.redfin.com/TX/Fort-Worth/123-Example-St/home/12345',
  latitude: 32.7,
  longitude: -97.3,
  details: { propertyType: 'Single Family', enrichedAt: 1234 },
  ...overrides
});

describe('HouseCard', () => {
  it('renders a normal house with its address and figures', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);

    expect(screen.getByTestId('house-card')).toBeInTheDocument();
    expect(screen.getByText(/123 Example St/)).toBeInTheDocument();
    // No rent saved on this fixture. The hint takes the strip's place rather than sitting
    // under a row of dashes, so the strip is absent entirely.
    expect(screen.getByTestId('needs-rent-hint')).toBeInTheDocument();
    expect(screen.queryByTestId('verdict-strip')).not.toBeInTheDocument();
  });

  it('highlights Purchase and Expenses during the assumptions step', () => {
    render(<HouseCard house={house()} globalParams={globalParams} demoTarget="assumptions" />);

    expect(screen.getByTestId('toggle-purchase').parentElement).toHaveClass('ring-2');
    expect(screen.getByTestId('toggle-expenses').parentElement).toHaveClass('ring-2');
  });

  it('collapses all card detail behind a status-bearing header', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);

    const toggle = screen.getByTestId('toggle-house-card');
    const dot = screen.getByTestId('house-status-dot');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(dot).toHaveAttribute('aria-label', 'Primary metric is not ready');
    expect(dot).toHaveClass('bg-gray-300');
    expect(screen.getByTestId('rent-field')).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('rent-field')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Open listing on/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Show .* on map/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Expand house details')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('More property actions'));
    expect(screen.getByRole('menuitem', { name: 'Remove property' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Refresh listing details' })).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(screen.getByTestId('rent-field')).toBeInTheDocument();
  });

  it('uses a highlighted map icon as the per-house visibility toggle', () => {
    const onShowOnMap = vi.fn();
    const { rerender } = render(
      <HouseCard
        house={house()}
        globalParams={globalParams}
        mapVisible={false}
        onShowOnMap={onShowOnMap}
      />
    );

    const hiddenButton = screen.getByLabelText(/Show .* on map/i);
    expect(hiddenButton).toHaveAttribute('aria-pressed', 'false');
    expect(hiddenButton).not.toHaveClass('bg-pink-100');
    fireEvent.click(hiddenButton);
    expect(onShowOnMap).toHaveBeenCalledOnce();

    rerender(
      <HouseCard
        house={house()}
        globalParams={globalParams}
        mapVisible
        onShowOnMap={onShowOnMap}
      />
    );
    const visibleButton = screen.getByLabelText(/Hide .* from map/i);
    expect(visibleButton).toHaveAttribute('aria-pressed', 'true');
    expect(visibleButton).toHaveClass('bg-pink-100');
  });

  it('does not show a map action when coordinates are unavailable', () => {
    const onShowOnMap = vi.fn();
    render(
      <HouseCard
        house={house({ source: 'zillow', latitude: null, longitude: null })}
        globalParams={globalParams}
        mapVisible
        onShowOnMap={onShowOnMap}
      />
    );

    expect(screen.queryByLabelText(/(?:Show|Hide) .* on map/i)).not.toBeInTheDocument();
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('does not mistake a timestamp with no supplemental fields for completed details', () => {
    render(
      <HouseCard
        house={house({ details: { enrichedAt: 1234 } })}
        globalParams={globalParams}
      />
    );

    // A timestamp with no supplemental fields is not complete.
    expect(screen.getByTestId('basic-listing-details')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Open listing on/i)).not.toBeInTheDocument();
  });

  it('labels a map-added property as basic and opens Zillow to complete it', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<HouseCard house={house({
      source: 'zillow',
      url: 'https://www.zillow.com/homedetails/example/12345_zpid/',
      details: undefined
    })} globalParams={globalParams} />);

    expect(screen.getByTestId('basic-listing-details')).toHaveTextContent('Basic details');
    fireEvent.click(screen.getByRole('button', { name: /Open Zillow listing to complete/i }));
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'startZillowEnrichment',
      propertyID: '12345',
      url: 'https://www.zillow.com/homedetails/example/12345_zpid/'
    }, expect.any(Function));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('removes the basic-details prompt after meaningful listing data arrives', () => {
    render(<HouseCard house={house({
      source: 'zillow',
      details: { propertyType: 'Condo', enrichedAt: 1234 }
    })} globalParams={globalParams} />);

    expect(screen.queryByTestId('basic-listing-details')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Open listing on Zillow/i)).toBeInTheDocument();
  });

  it('offers a single-property export once the analysis is ready', async () => {
    const onExport = vi.fn().mockResolvedValue(undefined);
    const analyzed = house({ localParams: { sliderValue: 2500 } });
    render(<HouseCard house={analyzed} globalParams={globalParams} onExport={onExport} />);

    expect(screen.queryByRole('menuitem', { name: 'Export to Excel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More property actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export to Excel' }));

    await waitFor(() => expect(onExport).toHaveBeenCalledWith(analyzed));
    expect(screen.queryByRole('menuitem', { name: 'Export to Excel' })).not.toBeInTheDocument();
  });

  // The regression that made houses silently vanish from the panel.
  it.each([
    ['an unreadable price', { price: 'N/A' }],
    ['an empty price', { price: '' }],
    ['a zero price', { price: '$0' }],
    ['a missing address', { address: '' }]
  ])('still renders when the listing has %s', (_label, overrides) => {
    render(<HouseCard house={house(overrides as Partial<House>)} globalParams={globalParams} />);
    expect(screen.getByTestId('house-card')).toBeInTheDocument();
  });

  it('explains why cashflow is unavailable instead of showing nothing', () => {
    render(<HouseCard house={house({ price: 'N/A' })} globalParams={globalParams} />);

    expect(screen.getByTestId('analysis-error')).toBeInTheDocument();
    expect(screen.getByTestId('analysis-error')).toHaveTextContent(/readable price/i);
    // Nothing to analyse means neither the strip nor the hint -- just the reason.
    expect(screen.queryByTestId('verdict-strip')).not.toBeInTheDocument();
  });

  it('renders missing beds and baths as a dash, not "undefined"', () => {
    render(
      <HouseCard
        house={house({ beds: undefined as unknown as string, baths: undefined as unknown as string })}
        globalParams={globalParams}
      />
    );

    const card = screen.getByTestId('house-card');
    expect(card).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/undefined/);
  });

  // Was rendered to the user as the literal string "Infinity%".
  it('shows a dash rather than Infinity when nothing is invested', () => {
    // Zero down and zero closing costs, so total cash invested is genuinely $0 --
    // the case a real % down of 0 with no closing-cost assumption used to divide by zero on.
    // Cash-on-cash isn't in the default card metrics, so ask for it explicitly.
    const zeroCostGlobals: GlobalParameters = {
      ...globalParams,
      closingCostRate: 0,
      cardMetrics: { rental: ['cashOnCash', 'capRate', 'dscr'] }
    };
    render(
      <HouseCard
        house={house({
          localParams: {
            percentDown: 0,
            interestRate: null,
            price: null,
            sliderValue: 3000,
            additionalCashInvestment: 0,
            propertyTaxRate: null,
            vacancyRate: null,
            maintenanceRate: null,
            capExRate: null,
            managementRate: null,
            insuranceRate: null
          }
        })}
        globalParams={zeroCostGlobals}
      />
    );

    const coc = screen.getByTestId('cash-on-cash');
    expect(coc).toHaveTextContent('—');
    expect(coc.textContent).not.toMatch(/Infinity|NaN/);
  });

  // Deliberately inverted: there is no tax service, so reporting its failure told the user
  // about a feature that doesn't exist. Pinned so the message can't reappear by accident.
  it('stays silent about tax lookup failures while there is no tax service', () => {
    render(
      <HouseCard house={house({ taxError: 'Missing zip code' })} globalParams={globalParams} />
    );
    expect(screen.queryByText(/tax lookup/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Missing zip code/)).not.toBeInTheDocument();
  });

  it('stays silent about rent lookup failures while there is no rent service', () => {
    render(
      <HouseCard house={house({ rentError: 'Missing latitude/longitude' })} globalParams={globalParams} />
    );
    expect(screen.queryByTestId('rent-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByText(/Missing latitude\/longitude/)).not.toBeInTheDocument();
  });

  it('prompts for rent instead of showing returns computed against $0 income', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);
    expect(screen.getByTestId('needs-rent-hint')).toBeInTheDocument();
    // No strip at all, so there are no misleading figures to misread.
    expect(screen.queryByTestId('verdict-strip')).not.toBeInTheDocument();
    for (const id of ['monthly-cash-flow', 'cap-rate', 'cash-on-cash', 'dscr']) {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    }
  });

  it('renders exactly the three metrics chosen in the panel, in order', () => {
    const withRent = house({
      localParams: {
        percentDown: null, interestRate: null, price: null,
        additionalCashInvestment: 0, sliderValue: 3000, propertyTaxRate: null,
        vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null
      }
    });
    render(
      <HouseCard
        house={withRent}
        globalParams={{ ...globalParams, cardMetrics: { rental: ['grm', 'opexRatio', 'breakEvenRent'] } }}
      />
    );

    const strip = screen.getByTestId('verdict-strip');
    const rendered = [...strip.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid'));
    expect(rendered).toEqual(['grm', 'opex-ratio', 'break-even-rent']);
    // The defaults are not rendered when they weren't chosen.
    expect(screen.queryByTestId('monthly-cash-flow')).not.toBeInTheDocument();
  });

  it('customizes metrics for one card and can return it to the global selection', async () => {
    render(
      <HouseCard
        house={house({ localParams: { sliderValue: 3000 } })}
        globalParams={globalParams}
      />
    );

    fireEvent.click(screen.getByTestId('toggle-card-metrics'));
    expect(screen.getByTestId('card-metric-editor')).toHaveTextContent('Using global');
    fireEvent.change(screen.getByRole('combobox', { name: 'This card metric 1' }), {
      target: { value: 'grm' }
    });

    expect(screen.getByTestId('grm')).toBeInTheDocument();
    expect(screen.queryByTestId('monthly-cash-flow')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        writer: 'card-metrics',
        localParams: {
          cardMetrics: expect.objectContaining({ rental: expect.arrayContaining(['grm']) })
        }
      }));
    });

    expect(screen.getByTestId('card-metric-editor')).toHaveTextContent('Custom');
    fireEvent.click(screen.getByRole('button', { name: 'Use global metrics' }));
    expect(screen.getByTestId('monthly-cash-flow')).toBeInTheDocument();
    expect(screen.queryByTestId('grm')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        writer: 'card-metrics',
        localParams: { cardMetrics: {} }
      }));
    });
  });

  it('shows an accessible calculation explanation for each displayed metric', () => {
    render(
      <HouseCard
        house={house({ localParams: { sliderValue: 3000 } })}
        globalParams={globalParams}
      />
    );

    const capHelp = screen.getByRole('button', { name: 'How Cap rate is calculated' });
    const tooltipId = capHelp.getAttribute('aria-describedby');
    expect(tooltipId).toBeTruthy();
    fireEvent.focus(capHelp);
    expect(document.getElementById(tooltipId!)).toHaveTextContent(
      /Cap rate.*\(Annual NOI ÷ purchase price\) × 100.*Financing is not included\./
    );
    expect(screen.getAllByRole('button', { name: /^How .* is calculated$/ })).toHaveLength(3);
  });

  it('falls back to defaults when the stored metric selection is unusable', () => {
    const withRent = house({
      localParams: {
        percentDown: null, interestRate: null, price: null,
        additionalCashInvestment: 0, sliderValue: 3000, propertyTaxRate: null,
        vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null
      }
    });
    render(
      <HouseCard
        house={withRent}
        globalParams={{
          ...globalParams,
          // A key that no longer exists plus a duplicate: what a stale storage value looks like.
          cardMetrics: { rental: ['notAMetric' as unknown as MetricKey, 'capRate', 'capRate'] }
        }}
      />
    );

    const strip = screen.getByTestId('verdict-strip');
    const rendered = [...strip.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid'));
    expect(rendered).toHaveLength(3);
    expect(new Set(rendered).size).toBe(3);
    expect(rendered).toContain('cap-rate');
  });

  it('shows the verdict strip once rent is known from a saved slider value', () => {
    render(
      <HouseCard
        house={house({
          localParams: {
            percentDown: null, interestRate: null, price: null,
            additionalCashInvestment: 0, sliderValue: 3000, propertyTaxRate: null,
            vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null
          }
        })}
        globalParams={globalParams}
      />
    );

    expect(screen.queryByTestId('needs-rent-hint')).not.toBeInTheDocument();
    expect(screen.getByTestId('monthly-cash-flow')).toHaveTextContent(/\$-?[\d,]+/);
    expect(screen.getByTestId('cap-rate')).toHaveTextContent(/%/);
    expect(screen.getByTestId('dscr')).toHaveTextContent(/x$/);
  });

  it('a per-house rate override in the expenses dropdown changes the computed figures', () => {
    const withDefaultVacancy = house({
      localParams: {
        percentDown: null, interestRate: null, price: null,
        additionalCashInvestment: 0, sliderValue: 2000, propertyTaxRate: null,
        vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null
      }
    });
    const withOverriddenVacancy = house({
      localParams: {
        percentDown: null, interestRate: null, price: null,
        additionalCashInvestment: 0, sliderValue: 2000, propertyTaxRate: null,
        vacancyRate: 50, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null
      }
    });

    const { unmount } = render(<HouseCard house={withDefaultVacancy} globalParams={globalParams} />);
    const defaultCashFlow = screen.getByTestId('monthly-cash-flow').textContent;
    unmount();

    render(<HouseCard house={withOverriddenVacancy} globalParams={globalParams} />);
    const overriddenCashFlow = screen.getByTestId('monthly-cash-flow').textContent;

    // A 50% vacancy override should visibly drag cash flow down relative to the global default.
    expect(overriddenCashFlow).not.toBe(defaultCashFlow);
  });

  it('keeps paid tax history opt-in and persists the selected year', async () => {
    render(<HouseCard house={house({
      details: { tax: {
        annualAmount: 1582,
        year: 2024,
        estimatedMonthlyAmount: 508,
        estimatedSourceLabel: 'Zillow payment estimate',
        history: [
          { year: 2024, annualAmount: 1582, assessedValue: 44900 },
          { year: 2023, annualAmount: 1500, assessedValue: 43000 }
        ]
      } },
      localParams: { sliderValue: 2500 }
    })} globalParams={globalParams} />);

    fireEvent.click(screen.getByTestId('toggle-expenses'));
    expect(screen.getByLabelText('Property tax basis')).toHaveValue('rate');
    expect(screen.getByText(/Using: Global manual tax rate/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Property tax basis'), { target: { value: 'history' } });
    expect(screen.getByLabelText('Paid property tax year')).toHaveValue('2024');
    fireEvent.change(screen.getByLabelText('Paid property tax year'), { target: { value: '2023' } });
    expect(screen.getByText(/Using: 2023 paid tax/)).toBeInTheDocument();

    await waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      action: 'updateLocalParams',
      localParams: expect.objectContaining({ taxValueSource: 'history', taxHistoryYear: 2023 })
    })));
  });

  it('uses the underwriting baseline by default in the app and stores edits separately', async () => {
    render(<HouseCard
      house={house({
        details: { tax: { estimatedMonthlyAmount: 900, estimatedSourceLabel: 'Site estimate' } },
        localParams: { sliderValue: 2500 }
      })}
      globalParams={globalParams}
      taxBaseline={{
        zip: '76179', effectiveRate: 0.01423857, aggregateTax: 100,
        aggregateHomeValue: 7000, relativeMarginOfError: 0.08,
        confidence: 'high', vintage: 2024
      }}
    />);

    fireEvent.click(screen.getByTestId('toggle-expenses'));
    expect(screen.getByLabelText('Property tax basis')).toHaveValue('zip');
    expect(screen.getByText(/Using: Underwriting estimate · ZIP 76179 · highest of 1 matched baseline/)).toBeInTheDocument();
    expect(screen.getByText(/not an assessor quote/)).toBeInTheDocument();
    expect(screen.getByTestId('rate-field-Property tax')).toHaveValue('1.423857');

    fireEvent.change(screen.getByTestId('rate-field-Property tax'), { target: { value: '1.6' } });
    fireEvent.blur(screen.getByTestId('rate-field-Property tax'));

    await waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      action: 'updateLocalParams',
      localParams: expect.objectContaining({ taxValueSource: 'zip', zipTaxRate: 1.6 })
    })));
  });

  /**
   * Regression: switching a house's mode while a section only the old mode has (Rent,
   * absent from Flip) is open used to crash the whole card. `openSection` survives the
   * mode switch as component state; `MODES['flip'].sections.find(s => s.id === 'rent')`
   * then returns undefined, and the render used to call renderSection on it unguarded.
   */
  it('does not crash when the mode changes away from a section that is open', () => {
    const { rerender } = render(<HouseCard house={house()} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    expect(screen.getByTestId('rent-field')).toBeInTheDocument();

    rerender(
      <HouseCard
        house={house({ localParams: { mode: 'flip', arv: 520000 } })}
        globalParams={globalParams}
      />
    );

    expect(screen.getByTestId('house-card')).toBeInTheDocument();
    expect(screen.queryByTestId('rent-field')).not.toBeInTheDocument();
  });
});

/**
 * Comps in the card. These exercise the panel half of docs/comp-workflow.md: dots and a
 * list render from house.comps (never written by this card, only by the worker), and
 * picking a comp goes through setParam + commit -- the same path a keystroke takes.
 */
describe('HouseCard comps', () => {
  const rentComp = (over: Partial<Comp> = {}): Comp => ({
    source: 'redfin', propertyID: '555', kind: 'rent', address: '456 Comp Ave, Austin, TX 78745',
    amount: 2100, amountLabel: 'rent', beds: '3', baths: '2', sqft: '1400',
    url: 'https://www.redfin.com/x/455/home/555', soldDate: null, capturedAt: 1_000,
    ...over
  });

  it('shows all three rent-comp sources even with no comps yet', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    expect(screen.getByTestId('find-rent-comps-redfin')).toBeInTheDocument();
    expect(screen.getByTestId('find-rent-comps-zillow')).toBeInTheDocument();
    expect(screen.getByTestId('find-rent-comps-homes')).toBeInTheDocument();
    expect(screen.getByTestId('find-rent-comps-redfin')).toHaveClass('border-gray-200');
    expect(screen.getByTestId('find-rent-comps-zillow')).toHaveClass('border-gray-200');
    expect(screen.getByTestId('find-rent-comps-homes')).toHaveClass('border-gray-200');
    expect(screen.getByTestId('find-rent-comps-redfin')).toHaveTextContent(/^Redfin$/);
    expect(screen.getByTestId('find-rent-comps-zillow')).toHaveTextContent(/^Zillow$/);
    expect(screen.getByTestId('find-rent-comps-homes')).toHaveTextContent(/^Homes\.com$/);
    expect(screen.queryByTestId('comp-dots')).not.toBeInTheDocument();
  });

  it('makes the rent-comp site buttons explicit during the guided step', () => {
    render(<HouseCard house={house()} globalParams={globalParams} demoTarget="rent-comps" />);
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByText(/Click a site to find rent comps/i)).toBeInTheDocument();
    expect(screen.getByTestId('find-rent-comps-redfin')).toHaveClass('border-gray-200');
    expect(screen.getByTestId('find-rent-comps-zillow')).toHaveClass('border-gray-200');
    expect(screen.getByTestId('find-rent-comps-homes')).toHaveClass('border-gray-200');
  });

  it('keeps rent-comp rows collapsed until the compact summary is expanded', () => {
    render(
      <HouseCard
        house={house({ comps: [rentComp({ propertyID: '1' }), rentComp({ propertyID: '2', amount: 2400 })] })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getAllByTestId('comp-dot')).toHaveLength(2);
    expect(screen.getByTestId('comp-list')).toHaveTextContent('2 comps');
    expect(screen.queryByTestId('comp-list-rows')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /2 comps · average/ }));

    expect(screen.getByTestId('comp-list-rows')).toBeInTheDocument();
    expect(screen.getByTestId('comp-list')).toHaveTextContent('456 Comp Ave, Austin, TX 78745');
  });

  it('clicking a comp dot sets rent to that comp\'s amount', () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 0, percentDown: null, interestRate: null, price: null, additionalCashInvestment: 0, propertyTaxRate: null, vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null },
          comps: [rentComp({ amount: 2750 })]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByTestId('comp-dot'));

    expect(screen.getByTestId('rent-field')).toHaveValue('$2,750');
  });

  it('clicking a listed comp row snaps rent to that comp', () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 2200, rentValueSource: 'manual' },
          comps: [rentComp({ amount: 2750 })]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByRole('button', { name: /1 comp · average/ }));
    fireEvent.click(screen.getByRole('button', { name: /Use comp 456 Comp Ave.*\$2,750 per month/ }));

    expect(screen.getByTestId('rent-field')).toHaveValue('$2,750');
  });

  it('gives each comp a separate listing link beside its remove control', () => {
    render(
      <HouseCard
        house={house({ comps: [rentComp()] })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByRole('button', { name: /1 comp · average/ }));

    const link = screen.getByRole('link', { name: `Open comp listing ${rentComp().address} on Redfin` });
    expect(link).toHaveAttribute('href', rentComp().url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByLabelText(`Remove comp ${rentComp().address}`)).toBeInTheDocument();
  });

  it('defaults an untouched rent to the comp average', async () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 0, percentDown: null, interestRate: null, price: null, additionalCashInvestment: 0, propertyTaxRate: null, vacancyRate: null, maintenanceRate: null, capExRate: null, managementRate: null, insuranceRate: null },
          comps: [rentComp({ propertyID: '1', amount: 2000 }), rentComp({ propertyID: '2', amount: 3000 })]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByTestId('rent-field')).toHaveValue('$2,500');
    expect(screen.getByTestId('rent-value-source')).toHaveTextContent('Using comp average');
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        localParams: expect.objectContaining({ sliderValue: 2500, rentValueSource: 'comp-average' })
      }));
    });
  });

  it('uses a captured estimate only when there are no comps', () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 0 },
          rentEstimate: { min: 2000, iqrlow: 2150, mid: 2300, iqrhigh: 2450, max: 2600 }
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByTestId('rent-field')).toHaveValue('$2,300');
    expect(screen.getByTestId('rent-value-source')).toHaveTextContent('Using captured estimate');
  });

  it('fits rent bounds to rent evidence instead of a high property price', () => {
    render(
      <HouseCard
        house={house({ price: '$600,000', localParams: { sliderValue: 3000 } })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    const slider = screen.getByRole('slider', { name: 'Selected monthly rent' });
    expect(slider).toHaveAttribute('min', '2550');
    expect(slider).toHaveAttribute('max', '3450');
    expect(screen.getByTestId('rent-range-control')).not.toHaveTextContent('$10,000');
  });

  it('never replaces a migrated or newly typed manual rent when comps change', () => {
    const initial = house({
      localParams: { sliderValue: 2600 },
      comps: [rentComp({ propertyID: '1', amount: 2000 })]
    });
    const { rerender } = render(<HouseCard house={initial} globalParams={globalParams} />);
    expect(screen.getByTestId('rent-field')).toHaveValue('$2,600');

    fireEvent.change(screen.getByTestId('rent-field'), { target: { value: '2750' } });
    rerender(
      <HouseCard
        house={house({
          ...initial,
          comps: [rentComp({ propertyID: '1', amount: 2000 }), rentComp({ propertyID: '2', amount: 4000 })]
        })}
        globalParams={globalParams}
      />
    );

    expect(screen.getByTestId('rent-field')).toHaveValue('2750');
  });

  it('removing a comp sends removeComp with the target house and comp identity', () => {
    render(
      <HouseCard
        house={house({ propertyID: '999', comps: [rentComp()] })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByRole('button', { name: /1 comp · average/ }));
    fireEvent.click(screen.getByLabelText(/Remove comp/));

    const sent = vi.mocked(chrome.runtime.sendMessage).mock.calls
      .map(([msg]) => msg as { action?: string; targetKey?: string; compKeys?: string[] })
      .find((msg) => msg?.action === 'removeComp');
    expect(sent?.targetKey).toBe('redfin:999');
    expect(sent?.compKeys).toEqual(['redfin:555:rent']);
  });

  it('shows one sale comp with both source links for a legacy cross-site duplicate', () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 0, mode: 'flip', arv: 520000 },
          comps: [
            rentComp({ kind: 'sold', amount: 495000 }),
            rentComp({
              source: 'zillow', propertyID: '999', kind: 'sold', amount: 500000,
              address: '456 COMP AVE, AUSTIN, TX 78745', url: 'https://www.zillow.com/homedetails/999_zpid/'
            })
          ]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-resale'));

    expect(screen.getAllByTestId('comp-dot')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /1 comp · median/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /1 comp · median/ }));
    expect(screen.getByRole('link', { name: /on Redfin/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /on Zillow/ })).toBeInTheDocument();
  });

  it('shows source-selectable sale comps and sale comps under a flip\'s ARV section', () => {
    render(
      <HouseCard
        house={house({
          localParams: { sliderValue: 0, mode: 'flip', arv: 520000 },
          comps: [rentComp({ kind: 'sold', amount: 495000, amountLabel: 'last-list' })]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-resale'));

    expect(screen.getByTestId('find-sale-comps-redfin')).toBeInTheDocument();
    expect(screen.getByTestId('find-sale-comps-zillow')).toBeInTheDocument();
    expect(screen.getByTestId('find-sale-comps-homes')).toBeInTheDocument();
    expect(screen.getByTestId('find-sale-comps-redfin')).toHaveTextContent(/^Redfin$/);
    expect(screen.getByTestId('find-sale-comps-zillow')).toHaveTextContent(/^Zillow$/);
    expect(screen.getByTestId('find-sale-comps-homes')).toHaveTextContent(/^Homes\.com$/);
    expect(screen.getByTestId('sale-range-control')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Selected after-repair value' }))
      .toHaveAttribute('min', '420000');
    expect(screen.getByRole('slider', { name: 'Selected after-repair value' }))
      .toHaveAttribute('max', '600000');
    expect(screen.getByTestId('comp-dot')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('comp-dot'));
    expect(screen.getByTestId('param-arv')).toHaveValue('$495,000');
    fireEvent.click(screen.getByRole('button', { name: /1 comp · median/ }));
    expect(screen.getByTestId('comp-list')).toHaveTextContent('(last list)');
  });

  it('starts a comp session for the selected source and the same subject house', () => {
    render(<HouseCard house={house({ propertyID: '777' })} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByTestId('find-rent-comps-zillow'));

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'startCompSession', targetKey: 'redfin:777', kind: 'rent', searchSource: 'zillow' })
    );
  });
});

describe('HouseCard unit rents', () => {
  const unitRent = {
    enabled: true,
    groups: [
      { id: 'two-one', label: 'Both floors', quantity: 2, beds: 2, baths: 1, monthlyRent: 1500 }
    ]
  };
  const scopedComp = (over: Partial<Comp> = {}): Comp => ({
    source: 'redfin', propertyID: '555', kind: 'rent', unitGroupId: 'two-one',
    address: '456 Unit Comp Ave, Austin, TX 78745', amount: 1700, amountLabel: 'rent',
    beds: '2', baths: '1', sqft: '900', url: 'https://www.redfin.com/home/555', capturedAt: 1_000,
    ...over
  });

  it('keeps the collapsed row light and opens the manual editor from Multi-rent', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByTestId('rent-mode-multi'));

    expect(screen.getByTestId('unit-mix-editor')).toBeInTheDocument();
    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('3 of 3 bedrooms');
  });

  it('returns from an unsaved Multi-rent draft to Single Rent without requiring Save', () => {
    render(<HouseCard house={house()} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    vi.mocked(chrome.runtime.sendMessage).mockClear();

    fireEvent.click(screen.getByTestId('rent-mode-multi'));
    expect(screen.getByTestId('unit-mix-editor')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('rent-mode-single'));

    expect(screen.queryByTestId('unit-mix-editor')).not.toBeInTheDocument();
    expect(screen.getByTestId('rent-mode-single')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('rent-field')).toBeInTheDocument();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'updateLocalParams', writer: 'unit-rents' })
    );
  });

  it('uses grouped rent as the card total without leaving a second editable gross field', () => {
    render(
      <HouseCard
        house={house({ beds: '4', baths: '2', localParams: { sliderValue: 999, unitRent } })}
        globalParams={globalParams}
      />
    );

    expect(screen.queryByTestId('rent-field')).not.toBeInTheDocument();
    expect(screen.getByText('$3,000 · 2 units')).toBeInTheDocument();
  });

  it('routes every search site to the selected unit layout', () => {
    render(
      <HouseCard
        house={house({ propertyID: '777', beds: '4', baths: '2', localParams: { sliderValue: 3000, unitRent } })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    for (const source of ['redfin', 'zillow', 'homes']) {
      fireEvent.click(screen.getByTestId(`find-rent-comps-${source}-two-one`));
    }

    for (const source of ['redfin', 'zillow', 'homes']) {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'startCompSession', targetKey: 'redfin:777', kind: 'rent',
        searchSource: source, unitGroupId: 'two-one'
      }));
    }
  });

  it('defaults an untouched unit layout to its own comp average', async () => {
    const emptyUnitRent = {
      ...unitRent,
      groups: [{ ...unitRent.groups[0], monthlyRent: null, rentValueSource: 'unset' as const }]
    };
    render(
      <HouseCard
        house={house({
          beds: '4', baths: '2', localParams: { sliderValue: 2400, unitRent: emptyUnitRent },
          comps: [
            scopedComp({ propertyID: '1', amount: 1600 }),
            scopedComp({ propertyID: '2', amount: 1800 })
          ]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByTestId('unit-rent-field-two-one')).toHaveValue(1700);
    expect(screen.getByTestId('gross-unit-rent')).toHaveTextContent('$3,400');
    expect(screen.getByText(/Using comp average/)).toBeInTheDocument();
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        localParams: expect.objectContaining({
          unitRent: expect.objectContaining({
            groups: [expect.objectContaining({ monthlyRent: 1700, rentValueSource: 'comp-average' })]
          })
        })
      }));
    });
  });

  it('shows only the selected layout comps and applies their average to gross rent', async () => {
    render(
      <HouseCard
        house={house({
          beds: '4', baths: '2', localParams: { sliderValue: 3000, unitRent },
          comps: [
            scopedComp({ propertyID: '1', amount: 1600 }),
            scopedComp({ propertyID: '2', amount: 1800 }),
            scopedComp({ propertyID: '3', unitGroupId: 'other', amount: 900 }),
            scopedComp({ propertyID: '4', unitGroupId: undefined, amount: 5000 })
          ]
        })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByTestId('comp-list')).toHaveTextContent('2 comps · average $1,700');
    expect(screen.getByTestId('comp-list')).not.toHaveTextContent('$900');
    expect(screen.getByTestId('comp-list')).not.toHaveTextContent('$5,000');
    fireEvent.click(screen.getByText('Use average'));

    expect(screen.getByTestId('gross-unit-rent')).toHaveTextContent('$3,400');
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        localParams: expect.objectContaining({
          sliderValue: 3400,
          unitRent: expect.objectContaining({
            groups: [expect.objectContaining({ id: 'two-one', monthlyRent: 1700 })]
          })
        })
      }));
    });
  });

  it('switches back to one rent without deleting the saved layouts', async () => {
    render(
      <HouseCard
        house={house({ beds: '4', baths: '2', localParams: { sliderValue: 3000, unitRent } })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.click(screen.getByTestId('rent-mode-single'));

    expect(screen.getByTestId('rent-field')).toBeInTheDocument();
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        localParams: expect.objectContaining({
          unitRent: expect.objectContaining({
            enabled: false,
            groups: [expect.objectContaining({ id: 'two-one', monthlyRent: 1500 })]
          })
        })
      }));
    });
  });

  it('makes the reversible rent modes visible and restores the prior single rent', async () => {
    const multiWithSingle = {
      ...unitRent,
      singleRent: 2400,
      groups: unitRent.groups.map((group) => ({ ...group, rentValueSource: 'manual' as const }))
    };
    render(
      <HouseCard
        house={house({ beds: '4', baths: '2', localParams: { sliderValue: 3000, unitRent: multiWithSingle } })}
        globalParams={globalParams}
      />
    );
    fireEvent.click(screen.getByTestId('toggle-income'));

    expect(screen.getByTestId('rent-mode-multi')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Switching keeps both rent setups/)).toHaveTextContent('1 saved layout');
    vi.mocked(chrome.runtime.sendMessage).mockClear();
    fireEvent.click(screen.getByTestId('rent-mode-single'));

    expect(screen.getByTestId('rent-mode-single')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('rent-field')).toHaveValue('$2,400');
    await waitFor(() => {
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateLocalParams',
        localParams: expect.objectContaining({ sliderValue: 2400 })
      }));
    });
    const modeWrites = vi.mocked(chrome.runtime.sendMessage).mock.calls
      .map(([message]) => message as { action?: string; localParams?: Record<string, unknown> })
      .filter((message) => message?.action === 'updateLocalParams');
    expect(modeWrites).toHaveLength(1);
    expect(modeWrites[0].localParams).toMatchObject({
      sliderValue: 2400,
      unitRent: expect.objectContaining({ enabled: false })
    });
  });

  it('does not overwrite a per-unit rent being typed when a comp lands at the same revision', () => {
    const initial = house({
      rev: 4, beds: '4', baths: '2',
      localParams: { sliderValue: 3000, unitRent }
    });
    const { rerender } = render(<HouseCard house={initial} globalParams={globalParams} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    fireEvent.change(screen.getByTestId('unit-rent-field-two-one'), { target: { value: '1750' } });

    rerender(
      <HouseCard
        house={house({
          ...initial,
          comps: [scopedComp()],
          localParams: { sliderValue: 3000, unitRent }
        })}
        globalParams={globalParams}
      />
    );

    expect(screen.getByTestId('unit-rent-field-two-one')).toHaveValue(1750);
    expect(screen.getByTestId('gross-unit-rent')).toHaveTextContent('$3,500');
  });
});
