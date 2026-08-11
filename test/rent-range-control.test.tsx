import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import RentRangeControl from '../src/RentRangeControl';

const comps = [
  { source: 'redfin', propertyID: '1', address: 'One Comp St', amount: 1800 },
  { source: 'zillow', propertyID: '2', address: 'Two Comp St', amount: 2200 },
  { source: 'homes', propertyID: '3', address: 'Three Comp St', amount: 2200 }
];

describe('RentRangeControl', () => {
  it('puts the selected rent, comps, average, and endpoints on one scale', () => {
    render(
      <RentRangeControl value={2100} comps={comps} bounds={{ min: 1500, max: 2500 }} onChange={() => {}} />
    );

    expect(screen.getByTestId('rent-range-control')).toHaveTextContent('$2,100');
    expect(screen.getByTestId('rent-range-control')).toHaveTextContent('$1,500');
    expect(screen.getByTestId('rent-range-control')).toHaveTextContent('$2,500');
    expect(screen.getByTestId('rent-average-marker')).toHaveTextContent('Avg $2,067');
    expect(screen.getAllByTestId('comp-dot')).toHaveLength(2);
    expect(screen.getAllByTestId('comp-dot')[0]).toHaveClass('border-purple-500');
    expect(screen.getAllByTestId('comp-dot')[0]).toHaveClass('z-20');
    expect(screen.getByText('$2,100')).toHaveClass('bg-blue-600');
    expect(screen.getByRole('slider')).toHaveClass('z-40', 'pointer-events-none');
    expect(screen.getByRole('slider').className).toContain('[&::-webkit-slider-thumb]:pointer-events-auto');
    expect(screen.getByText('Click a purple line to snap')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('expands its bounds to include an outlying manual rent and comp', () => {
    render(
      <RentRangeControl value={3200} comps={[comps[0]]} bounds={{ min: 2000, max: 2500 }} onChange={() => {}} />
    );
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('min', '1800');
    expect(slider).toHaveAttribute('max', '3200');
  });

  it('supports keyboard/native slider changes and selecting a comp marker', () => {
    const onChange = vi.fn();
    render(
      <RentRangeControl value={2100} comps={comps} bounds={{ min: 1500, max: 2500 }} onChange={onChange} />
    );
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2300' } });
    expect(onChange).toHaveBeenCalledWith(2300);
    fireEvent.click(screen.getAllByTestId('comp-dot')[0]);
    expect(onChange).toHaveBeenCalledWith(1800);
  });

  it('uses a compatible slider step for an exact manually entered rent', () => {
    render(
      <RentRangeControl value={1725} comps={[]} bounds={{ min: 1400, max: 2050 }} onChange={() => {}} />
    );

    expect(screen.getByRole('slider')).toHaveAttribute('step', '5');
    expect(screen.getByRole('slider')).toHaveValue('1725');
    expect(screen.getByTestId('rent-range-control')).toHaveTextContent('$1,725');
  });

  it('does not present the range minimum as a real rent while unset', () => {
    render(
      <RentRangeControl value={null} comps={[]} bounds={{ min: 500, max: 5000 }} onChange={() => {}} />
    );
    expect(screen.getByTestId('rent-range-control')).toHaveTextContent('Set rent');
  });

  it('supports sale comps with ARV labels and sale-sized slider steps', () => {
    const onChange = vi.fn();
    render(
      <RentRangeControl
        value={520000}
        comps={[{ ...comps[0], amount: 495000 }]}
        bounds={{ min: 445500, max: 544500 }}
        valueKind="sale"
        onChange={onChange}
      />
    );

    const range = screen.getByTestId('sale-range-control');
    expect(range).toHaveTextContent('$520,000');
    expect(range).not.toHaveTextContent('/mo');
    expect(screen.getByRole('slider', { name: 'Selected after-repair value' })).toHaveAttribute('step', '1000');
    fireEvent.click(screen.getByRole('button', { name: 'Use One Comp St: $495,000' }));
    expect(onChange).toHaveBeenCalledWith(495000);
  });
});
