import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CompSummary } from '../src/card/CompControls';
import { HouseCard, DEFAULT_GLOBAL_PARAMETERS } from '../src/App';
import type { Comp, House } from '../src/App';

const comp = (amount: number, kind: 'rent' | 'sold' = 'rent', extra: Partial<Comp> = {}): Comp => ({
  source: 'redfin', propertyID: String(amount), kind, address: `Comp ${amount}`,
  amount, amountLabel: kind, beds: '3', baths: '2', sqft: '1400',
  url: '/fixture', soldDate: null, capturedAt: 1000, ...extra
});

function Summary({ comps, statistic }: { comps: Comp[]; statistic: 'average' | 'median' }) {
  const [selected, setSelected] = useState(0);
  return <>
    <output data-testid="selected">{selected}</output>
    <CompSummary comps={comps} defaultStatistic={statistic} onPick={setSelected} onRemove={() => {}} />
  </>;
}

describe('comp summary ranges', () => {
  it('shows the rent range and preserves selection when comps change', () => {
    const { rerender } = render(<Summary comps={[comp(1200), comp(1500), comp(1800)]} statistic="average" />);
    expect(screen.getByTestId('comp-list')).toHaveTextContent('3 comps · average $1,500 · $1,200 to $1,800');
    fireEvent.click(screen.getByRole('button', { name: /3 comps · average/ }));
    fireEvent.click(screen.getByRole('button', { name: /Use comp Comp 1200 at/ }));
    expect(screen.getByTestId('selected')).toHaveTextContent('1200');
    expect(screen.getByTestId('comp-list')).toHaveTextContent('$1,200 to $1,800');
    rerender(<Summary comps={[comp(1000), comp(2000)]} statistic="average" />);
    expect(screen.getByTestId('comp-list')).toHaveTextContent('$1,000 to $2,000');
    expect(screen.getByTestId('selected')).toHaveTextContent('1200');
  });

  it('sorts sold amounts for the range while keeping the median', () => {
    render(<Summary comps={[comp(300000, 'sold'), comp(250000, 'sold'), comp(275000, 'sold')]} statistic="median" />);
    expect(screen.getByTestId('comp-list')).toHaveTextContent('3 comps · median $275,000 · $250,000 to $300,000');
    fireEvent.click(screen.getByRole('button', { name: 'Use median' }));
    expect(screen.getByTestId('selected')).toHaveTextContent('275000');
    expect(screen.getByTestId('comp-list')).toHaveTextContent('$250,000 to $300,000');
  });

  it.each(['rent', 'sold'] as const)('hides the range for zero or one %s comp', (kind) => {
    const statistic = kind === 'rent' ? 'average' : 'median';
    const { rerender } = render(<Summary comps={[]} statistic={statistic} />);
    expect(screen.queryByTestId('comp-list')).not.toBeInTheDocument();
    rerender(<Summary comps={[comp(1500, kind)]} statistic={statistic} />);
    expect(screen.getByTestId('comp-list')).toHaveTextContent(`1 comp · ${statistic} $1,500`);
    expect(screen.getByTestId('comp-list')).not.toHaveTextContent(' to ');
  });

  it('uses only the matching unit group and rent kind in a unit summary', () => {
    const house: House = {
      address: 'Example', price: '$425,000', beds: '4', baths: '2', sqft: '1800',
      propertyID: 'subject', url: '/fixture', latitude: null, longitude: null,
      localParams: { sliderValue: 3000, unitRent: { enabled: true, groups: [
        { id: 'one', label: 'Unit', quantity: 2, beds: 2, baths: 1, monthlyRent: 1500 }
      ] } },
      comps: [
        comp(1200, 'rent', { unitGroupId: 'one' }),
        comp(1800, 'rent', { unitGroupId: 'one' }),
        comp(900, 'rent', { unitGroupId: 'other' }),
        comp(5000, 'rent'),
        comp(300000, 'sold', { unitGroupId: 'one' })
      ]
    };
    render(<HouseCard house={house} globalParams={DEFAULT_GLOBAL_PARAMETERS} />);
    fireEvent.click(screen.getByTestId('toggle-income'));
    expect(screen.getByTestId('comp-list')).toHaveTextContent('2 comps · average $1,500 · $1,200 to $1,800');
  });

  it('uses sold comps rather than rent comps in the resale summary', () => {
    const house: House = {
      address: 'Example', price: '$425,000', beds: '3', baths: '2', sqft: '1800',
      propertyID: 'subject', url: '/fixture', latitude: null, longitude: null,
      localParams: { sliderValue: 0, mode: 'flip', arv: 275000 },
      comps: [comp(300000, 'sold'), comp(250000, 'sold'), comp(275000, 'sold'), comp(1200)]
    };
    render(<HouseCard house={house} globalParams={DEFAULT_GLOBAL_PARAMETERS} />);
    fireEvent.click(screen.getByTestId('toggle-resale'));
    expect(screen.getByTestId('comp-list')).toHaveTextContent('3 comps · median $275,000 · $250,000 to $300,000');
  });
});
