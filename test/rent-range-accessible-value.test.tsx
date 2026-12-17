import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import RentRangeControl from '../src/RentRangeControl';

describe('RentRangeControl accessible value', () => {
  it('announces rent and updates the value after a slider change', () => {
    const onChange = vi.fn();
    function ControlledRange() {
      const [value, setValue] = useState(1500);
      return (
        <RentRangeControl
          value={value}
          comps={[]}
          bounds={{ min: 1000, max: 2000 }}
          onChange={(next) => { onChange(next); setValue(next); }}
        />
      );
    }

    render(<ControlledRange />);
    const slider = screen.getByRole('slider', { name: 'Selected monthly rent' });
    expect(slider).toHaveAttribute('aria-valuetext', '$1,500 per month');
    expect(slider).toHaveAttribute('min', '1000');
    expect(slider).toHaveAttribute('max', '2000');
    fireEvent.change(slider, { target: { value: '1750' } });
    expect(onChange).toHaveBeenCalledWith(1750);
    expect(slider).toHaveAttribute('aria-valuetext', '$1,750 per month');
  });

  it('announces sale prices without a monthly unit and preserves a custom label', () => {
    render(
      <RentRangeControl
        value={275000}
        comps={[]}
        bounds={{ min: 200000, max: 300000 }}
        valueKind="sale"
        ariaLabel="Custom sale amount"
        onChange={() => {}}
      />
    );
    expect(screen.getByRole('slider', { name: 'Custom sale amount' }))
      .toHaveAttribute('aria-valuetext', '$275,000');
  });

  it.each([
    { kind: 'rent' as const, label: 'Selected monthly rent', text: 'Set rent', minimum: '500' },
    { kind: 'sale' as const, label: 'Selected after-repair value', text: 'Set ARV', minimum: '0' }
  ])('announces an unset $kind value without implying a selection', ({ kind, label, text, minimum }) => {
    render(
      <RentRangeControl
        value={null}
        comps={[]}
        bounds={{ min: 500, max: 5000 }}
        valueKind={kind}
        onChange={() => {}}
      />
    );
    const slider = screen.getByRole('slider', { name: label });
    expect(slider).toHaveValue(minimum);
    expect(slider).toHaveAttribute('aria-valuetext', text);
  });
});
