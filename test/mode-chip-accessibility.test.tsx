import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ModePicker from '../src/card/ModePicker';
import { DEFAULT_GLOBAL_PARAMETERS } from '../src/App';
import type { House, ModeId } from '../src/types';

const house: House = {
  address: 'Example',
  price: '$400,000',
  beds: '3', baths: '2', sqft: '1800',
  propertyID: '12345',
  url: '/fixture',
  latitude: 32.7, longitude: -97.3,
  localParams: {}
};

function Picker() {
  const [mode, setMode] = useState<ModeId | null>(null);
  return (
    <ModePicker
      house={{ ...house, localParams: { ...house.localParams, mode } }}
      globalParams={{ ...DEFAULT_GLOBAL_PARAMETERS, mode: 'rental' }}
      overrides={{}}
      onPick={setMode}
    />
  );
}

describe('mode chip accessible name', () => {
  it('announces inheritance, explicit choices, and reset while preserving picker behavior', () => {
    render(<Picker />);
    const chip = screen.getByTestId('mode-chip');
    expect(chip).toHaveAccessibleName('Buy and hold — Inherited from global defaults');
    expect(chip).toHaveTextContent('Buy and hold');
    expect(chip).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByTestId('mode-tile-rental'));
    expect(chip).toHaveAccessibleName('Buy and hold — Chosen for this house');
    expect(chip).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(chip);
    fireEvent.click(screen.getByTestId('mode-tile-flip'));
    expect(chip).toHaveAccessibleName('Fix and flip — Chosen for this house');
    expect(chip).toHaveTextContent('Fix and flip');

    fireEvent.click(chip);
    fireEvent.click(screen.getByTestId('mode-reset'));
    expect(chip).toHaveAccessibleName('Buy and hold — Inherited from global defaults');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
  });
});
