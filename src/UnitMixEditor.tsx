import { useEffect, useMemo, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import {
  createRentUnitGroup,
  listingUnitTotal,
  rentUnitGroupLabel,
  validateUnitMix
} from './unit-rents';
import type { RentUnitGroup } from './unit-rents';

const inputClass = 'w-full min-w-0 border border-gray-300 dark:border-gray-600 rounded p-1.5 '
  + 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm tabular-nums';

function BufferedNumberInput({
  value,
  onChange,
  allowEmpty = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number | null;
  onChange: (value: number | null) => void;
  allowEmpty?: boolean;
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));

  useEffect(() => {
    setDraft(value === null ? '' : String(value));
  }, [value]);

  return (
    <input
      {...props}
      value={draft}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        if (next === '') {
          if (allowEmpty) onChange(null);
          return;
        }
        const parsed = Number(next);
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
      onBlur={(event) => {
        props.onBlur?.(event);
        if (draft === '') {
          setDraft(value === null ? '' : String(value));
          return;
        }
        const parsed = Number(draft);
        setDraft(Number.isFinite(parsed) ? String(parsed) : (value === null ? '' : String(value)));
      }}
    />
  );
}

function initialDraft(
  initial: RentUnitGroup[],
  listingBeds: string | number | null | undefined,
  listingBaths: string | number | null | undefined,
  currentRent: number
): RentUnitGroup[] {
  if (initial.length > 0) return initial.map((group) => ({ ...group }));
  return [createRentUnitGroup({
    beds: listingUnitTotal(listingBeds) ?? 0,
    baths: listingUnitTotal(listingBaths) ?? 0,
    monthlyRent: currentRent > 0 ? currentRent : null
  })];
}

export default function UnitMixEditor({
  initial,
  listingBeds,
  listingBaths,
  currentRent,
  onCancel,
  onSave
}: {
  initial: RentUnitGroup[];
  listingBeds: string | number | null | undefined;
  listingBaths: string | number | null | undefined;
  currentRent: number;
  onCancel: () => void;
  onSave: (groups: RentUnitGroup[]) => void;
}) {
  const [groups, setGroups] = useState<RentUnitGroup[]>(() =>
    initialDraft(initial, listingBeds, listingBaths, currentRent)
  );
  const validation = useMemo(
    () => validateUnitMix(groups, listingBeds, listingBaths),
    [groups, listingBeds, listingBaths]
  );

  const update = (id: string, patch: Partial<RentUnitGroup>) => {
    setGroups((current) => current.map((group) => group.id === id ? { ...group, ...patch } : group));
  };

  const countLine = [
    validation.beds.expected === null
      ? `${validation.beds.actual} bedrooms entered`
      : `${validation.beds.actual} of ${validation.beds.expected} bedrooms`,
    validation.baths.expected === null
      ? `${validation.baths.actual} bathrooms entered`
      : `${validation.baths.actual} of ${validation.baths.expected} bathrooms`
  ].join(' · ');
  const totalsMatch = validation.beds.matches && validation.baths.matches;
  const totalUnits = groups.reduce((total, group) => total + group.quantity, 0);

  return (
    <div className="space-y-3" data-testid="unit-mix-editor">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200">Unit mix</p>
          <p className="text-xs text-gray-400 dark:text-gray-500">One row per unique layout.</p>
        </div>
        <button
          type="button"
          className="text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>

      <div className="space-y-3">
        {groups.map((group, index) => (
          <div key={group.id} className="border-t border-gray-200 pt-3 first:border-t-0 first:pt-0 dark:border-gray-700" data-testid="unit-group-draft">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                {rentUnitGroupLabel(group, index)}
              </span>
              {groups.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${rentUnitGroupLabel(group, index)}`}
                  className="text-xs text-red-500 hover:text-red-600"
                  onClick={() => setGroups((current) => current.filter((candidate) => candidate.id !== group.id))}
                >
                  Remove
                </button>
              )}
            </div>

            <label className="mb-2 block text-xs text-gray-500 dark:text-gray-400">
              Label <span className="text-gray-400 dark:text-gray-500">(optional)</span>
              <input
                className={`${inputClass} mt-1`}
                type="text"
                value={group.label ?? ''}
                placeholder="e.g. Unit A or first floor"
                onChange={(event) => update(group.id, { label: event.target.value })}
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-gray-500 dark:text-gray-400">
                Quantity
                <BufferedNumberInput
                  className={`${inputClass} mt-1`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={group.quantity}
                  onChange={(value) => value !== null && update(group.id, { quantity: value })}
                />
              </label>
              <label className="text-xs text-gray-500 dark:text-gray-400">
                Beds/unit
                <BufferedNumberInput
                  className={`${inputClass} mt-1`}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={group.beds}
                  onChange={(value) => value !== null && update(group.id, { beds: value })}
                />
              </label>
              <label className="text-xs text-gray-500 dark:text-gray-400">
                Baths/unit
                <BufferedNumberInput
                  className={`${inputClass} mt-1`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={group.baths}
                  onChange={(value) => value !== null && update(group.id, { baths: value })}
                />
              </label>
            </div>

            <label className="mt-2 block text-xs text-gray-500 dark:text-gray-400">
              Rent per unit
              <BufferedNumberInput
                className={`${inputClass} mt-1`}
                type="number"
                inputMode="decimal"
                min="0"
                step="25"
                value={group.monthlyRent}
                allowEmpty
                placeholder="Set after finding comps"
                onChange={(value) => update(group.id, { monthlyRent: value })}
              />
            </label>
          </div>
        ))}
      </div>

      <div>
        <p
          data-testid="unit-total-validation"
          className={`text-xs ${totalsMatch
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-amber-700 dark:text-amber-300'}`}
        >
          {totalsMatch ? '✓ ' : '⚠ Listing totals differ · '}{countLine}
        </p>
        {validation.groupErrors.map((error) => (
          <p key={error} className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
        ))}
      </div>

      <p className="text-xs font-medium text-gray-700 dark:text-gray-200" data-testid="total-units">
        Total units: {Number.isFinite(totalUnits) ? totalUnits : '—'}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="text-xs text-blue-600 hover:underline dark:text-blue-400"
          onClick={() => setGroups((current) => [...current, createRentUnitGroup()])}
        >
          + Add another layout
        </button>
        <button
          type="button"
          data-testid="save-unit-mix"
          disabled={!validation.ready}
          className={`rounded px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-40 ${totalsMatch
            ? 'bg-blue-600 hover:bg-blue-700'
            : 'bg-amber-600 hover:bg-amber-700'}`}
          onClick={() => onSave(groups.map((group) => ({ ...group, label: group.label?.trim() || '' })))}
        >
          Save units
        </button>
      </div>
    </div>
  );
}
