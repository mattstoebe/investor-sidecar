import { useMemo } from 'react';

interface RentMarker {
  source: string;
  propertyID: string;
  address: string;
  amount: number;
}

const gcd = (left: number, right: number): number => {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b > 0) [a, b] = [b, a % b];
  return a;
};

/** Keeps the preferred drag increment unless a displayed value needs finer precision. */
const alignedStep = (preferredStep: number, base: number, amounts: number[]): number => {
  const baseInCents = Math.round(base * 100);
  let stepInCents = Math.round(preferredStep * 100);
  for (const amount of amounts) {
    stepInCents = gcd(stepInCents, Math.round(amount * 100) - baseInCents);
    if (stepInCents === 1) break;
  }
  return Math.max(stepInCents / 100, 0.01);
};

export default function RentRangeControl({
  value,
  comps,
  bounds,
  onChange,
  ariaLabel,
  valueKind = 'rent'
}: {
  value: number | null;
  comps: RentMarker[];
  bounds: { min: number; max: number };
  onChange: (value: number) => void;
  ariaLabel?: string;
  valueKind?: 'rent' | 'sale';
}) {
  const scaleIncrement = valueKind === 'sale' ? 5000 : 50;
  const preferredInputStep = valueKind === 'sale' ? 1000 : 10;
  const resolvedAriaLabel = ariaLabel ?? (valueKind === 'sale' ? 'Selected after-repair value' : 'Selected monthly rent');
  const formatAmount = (amount: number) => `$${amount.toLocaleString()}${valueKind === 'rent' ? '/mo' : ''}`;
  const scale = useMemo(() => {
    const observed = [Number(value) || 0, ...comps.map((comp) => comp.amount)]
      .filter((amount) => Number.isFinite(amount) && amount > 0);
    const rawMin = Math.min(Number(bounds.min) || 0, ...observed);
    const rawMax = Math.max(Number(bounds.max) || 0, ...observed);
    const min = Math.max(0, Math.floor(rawMin / scaleIncrement) * scaleIncrement);
    const max = Math.max(Math.ceil(rawMax / scaleIncrement) * scaleIncrement, min + scaleIncrement * 2);
    return { min, max };
  }, [bounds.max, bounds.min, comps, scaleIncrement, value]);

  const selected = Math.min(scale.max, Math.max(scale.min, Number(value) || scale.min));
  const inputStep = alignedStep(
    preferredInputStep,
    scale.min,
    [selected, ...comps.map((comp) => comp.amount)]
  );
  const hasSelectedValue = Number(value) > 0;
  const percent = (amount: number) => scale.max === scale.min
    ? 0
    : Math.min(100, Math.max(0, ((amount - scale.min) / (scale.max - scale.min)) * 100));
  const selectedPercent = percent(selected);
  const average = comps.length > 0
    ? Math.round(comps.reduce((total, comp) => total + comp.amount, 0) / comps.length)
    : null;
  const averagePercent = average === null ? null : percent(average);

  const groupedMarkers = useMemo(() => {
    const grouped = new Map<number, RentMarker[]>();
    for (const comp of comps) {
      const current = grouped.get(comp.amount) ?? [];
      current.push(comp);
      grouped.set(comp.amount, current);
    }
    return [...grouped.entries()].map(([amount, matches]) => ({ amount, matches }));
  }, [comps]);

  const selectedPosition = selectedPercent < 10
    ? { left: 0 }
    : selectedPercent > 90
      ? { right: 0 }
      : { left: `${selectedPercent}%`, transform: 'translateX(-50%)' };

  return (
    <div className="relative h-[88px] w-full" data-testid={valueKind === 'sale' ? 'sale-range-control' : 'rent-range-control'}>
      <output
        className="absolute top-0 z-30 rounded bg-blue-600 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white shadow-sm"
        style={selectedPosition}
      >
        {hasSelectedValue ? `$${selected.toLocaleString()}` : valueKind === 'sale' ? 'Set ARV' : 'Set rent'}
      </output>

      <div className="absolute inset-x-0 top-[34px] h-1 rounded-full bg-gray-200 dark:bg-gray-700" aria-hidden="true" />

      {average !== null && (
        <div
          className="pointer-events-none absolute top-[25px] z-10 h-[25px] border-l border-dashed border-amber-500"
          style={{ left: `${averagePercent}%` }}
          data-testid="rent-average-marker"
          title={`Comp average ${formatAmount(average)}`}
        >
          <span className={`absolute top-[22px] whitespace-nowrap text-[10px] font-medium text-amber-600 dark:text-amber-400 ${
            Number(averagePercent) > 75 ? '-left-1 -translate-x-full' : 'left-1'
          }`}>
            Avg ${average.toLocaleString()}
          </span>
        </div>
      )}

      {groupedMarkers.map(({ amount, matches }) => (
        <button
          key={amount}
          type="button"
          data-testid="comp-dot"
          aria-label={`Use ${matches.length === 1 ? matches[0].address : `${matches.length} comps`}: ${formatAmount(amount)}`}
          title={`${matches.map((comp) => comp.address).join(' · ')} — ${formatAmount(amount)}`}
          className="absolute top-[25px] z-20 h-[20px] w-2 -translate-x-1/2 cursor-pointer border-l-2 border-purple-500 hover:border-purple-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400"
          style={{ left: `${percent(amount)}%` }}
          onClick={() => onChange(amount)}
        >
          {matches.length > 1 && (
            <span className="absolute -left-1.5 -top-3 rounded-full bg-purple-600 px-1 text-[8px] leading-3 text-white">
              {matches.length}
            </span>
          )}
        </button>
      ))}

      <input
        type="range"
        min={scale.min}
        max={scale.max}
        step={inputStep}
        value={selected}
        aria-label={resolvedAriaLabel}
        aria-valuetext={hasSelectedValue
          ? `$${selected.toLocaleString()}${valueKind === 'rent' ? ' per month' : ''}`
          : valueKind === 'sale' ? 'Set ARV' : 'Set rent'}
        className="pointer-events-none absolute inset-x-0 top-[25px] z-40 h-5 w-full cursor-pointer appearance-none bg-transparent
          [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:bg-transparent
          [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:relative [&::-webkit-slider-thumb]:z-40 [&::-webkit-slider-thumb]:mt-[-6px]
          [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none
          [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white
          [&::-webkit-slider-thumb]:bg-blue-600 [&::-webkit-slider-thumb]:shadow
          [&::-moz-range-track]:h-1 [&::-moz-range-track]:bg-transparent
          [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full
          [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-blue-600"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />

      <span className="absolute bottom-0 left-0 text-[10px] tabular-nums text-gray-400 dark:text-gray-500">
        ${scale.min.toLocaleString()}
      </span>
      <span className="absolute bottom-0 right-0 text-[10px] tabular-nums text-gray-400 dark:text-gray-500">
        ${scale.max.toLocaleString()}
      </span>
      {comps.length > 0 && (
        <span className="pointer-events-none absolute bottom-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-purple-600 dark:text-purple-400">
          Click a purple line to snap
        </span>
      )}
    </div>
  );
}
