import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import UnitMixEditor from '../src/UnitMixEditor';

const initial = [
  { id: 'a', label: 'A', quantity: 2, beds: 1, baths: 1, monthlyRent: null },
  { id: 'b', label: 'B', quantity: 3, beds: 1, baths: 1, monthlyRent: null }
];

describe('unit mix total', () => {
  it('tracks draft quantities, additions and removals without changing the saved mix on cancel', () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(<UnitMixEditor initial={initial} listingBeds={null} listingBaths={null} currentRent={0} onCancel={onCancel} onSave={onSave} />);

    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: 5');
    fireEvent.change(screen.getAllByLabelText('Quantity')[1], { target: { value: '4' } });
    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: 6');
    fireEvent.click(screen.getByText('+ Add another layout'));
    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: 7');
    fireEvent.click(screen.getByLabelText('Remove B'));
    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: 3');
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
    expect(initial[1].quantity).toBe(3);
  });

  it('keeps invalid quantities from enabling save or displaying NaN', () => {
    render(<UnitMixEditor initial={initial} listingBeds={null} listingBaths={null} currentRent={0} onCancel={() => {}} onSave={() => {}} />);
    fireEvent.change(screen.getAllByLabelText('Quantity')[1], { target: { value: '0' } });
    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: 2');
    expect(screen.getByTestId('total-units')).not.toHaveTextContent('NaN');
    expect(screen.getByTestId('save-unit-mix')).toBeDisabled();
  });

  it('shows a safe placeholder for a non-finite initial quantity', () => {
    render(<UnitMixEditor initial={[{ ...initial[0], quantity: NaN }]} listingBeds={null} listingBaths={null} currentRent={0} onCancel={() => {}} onSave={() => {}} />);
    expect(screen.getByTestId('total-units')).toHaveTextContent('Total units: —');
    expect(screen.getByTestId('save-unit-mix')).toBeDisabled();
  });
});
