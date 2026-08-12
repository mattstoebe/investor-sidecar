import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import UnitMixEditor from '../src/UnitMixEditor';

describe('UnitMixEditor', () => {
  it('starts with the listing totals and allows a valid single-layout save', () => {
    const onSave = vi.fn();
    render(
      <UnitMixEditor
        initial={[]}
        listingBeds="4"
        listingBaths="2"
        currentRent={2900}
        onCancel={() => {}}
        onSave={onSave}
      />
    );

    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('4 of 4 bedrooms');
    expect(screen.getByTestId('save-unit-mix')).toBeEnabled();
    fireEvent.click(screen.getByTestId('save-unit-mix'));
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({ quantity: 1, beds: 4, baths: 2, monthlyRent: 2900 })
    ]);
  });

  it('warns on mismatched totals but allows the user to save', () => {
    const onSave = vi.fn();
    render(
      <UnitMixEditor
        initial={[]}
        listingBeds="4"
        listingBaths="2"
        currentRent={0}
        onCancel={() => {}}
        onSave={onSave}
      />
    );

    const quantity = screen.getByLabelText('Quantity');
    fireEvent.change(quantity, { target: { value: '2' } });
    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('8 of 4 bedrooms');
    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('Listing totals differ');
    expect(screen.getByTestId('save-unit-mix')).toBeEnabled();
    expect(screen.getByTestId('save-unit-mix')).toHaveClass('bg-amber-600');
    fireEvent.click(screen.getByTestId('save-unit-mix'));
    expect(onSave).toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Beds/unit'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Baths/unit'), { target: { value: '1' } });
    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('4 of 4 bedrooms');
    expect(screen.getByTestId('save-unit-mix')).toBeEnabled();
    expect(screen.getByTestId('save-unit-mix')).toHaveClass('bg-blue-600');
  });

  it('allows a zero value to be cleared before typing a replacement', () => {
    render(
      <UnitMixEditor
        initial={[{ id: 'a', label: '', quantity: 1, beds: 0, baths: 0, monthlyRent: null }]}
        listingBeds="1"
        listingBaths="1"
        currentRent={0}
        onCancel={() => {}}
        onSave={() => {}}
      />
    );

    const beds = screen.getByLabelText('Beds/unit');
    fireEvent.change(beds, { target: { value: '' } });
    expect(beds).toHaveValue(null);
    fireEvent.change(beds, { target: { value: '1' } });
    expect(beds).toHaveValue(1);
    expect((beds as HTMLInputElement).value).toBe('1');
  });

  it('supports multiple distinct layouts for an asymmetric duplex', () => {
    const onSave = vi.fn();
    render(
      <UnitMixEditor
        initial={[
          { id: 'a', label: 'Unit A', quantity: 1, beds: 2, baths: 2, monthlyRent: 1700 },
          { id: 'b', label: 'Unit B', quantity: 1, beds: 1, baths: 1, monthlyRent: null }
        ]}
        listingBeds="3"
        listingBaths="3"
        currentRent={0}
        onCancel={() => {}}
        onSave={onSave}
      />
    );

    expect(screen.getAllByTestId('unit-group-draft')).toHaveLength(2);
    expect(screen.getByTestId('unit-total-validation')).toHaveTextContent('3 of 3 bedrooms');
    fireEvent.click(screen.getByTestId('save-unit-mix'));
    expect(onSave).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'a', label: 'Unit A', beds: 2, baths: 2 }),
      expect.objectContaining({ id: 'b', label: 'Unit B', beds: 1, baths: 1, monthlyRent: null })
    ]);
  });
});
