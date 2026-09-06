import { useEffect, useRef, useState } from 'react';
import BoundedTooltip from './BoundedTooltip';
import { TONE_CLASSES } from './metrics';
import type { StatTone } from './metrics';
import { inheritedValue, PARAMS } from './params';
import type { GlobalParameters, ParamKey } from './types';

export function useNumericTextBuffer(
  value: number | null,
  onChange: (value: number | null) => void,
  { min, max, format, onCommit }: {
    min?: number;
    max?: number;
    format?: (value: number) => string;
    onCommit?: () => void;
  } = {}
) {
  const display = (v: number | null) => (v === null || v === undefined ? '' : (format ? format(v) : String(v)));
  const [text, setText] = useState(display(value));
  const lastEmitted = useRef(value);

  useEffect(() => {
    if (value !== lastEmitted.current) {
      setText(display(value));
      lastEmitted.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const handleInput = (raw: string) => {
    setText(raw);
    const cleaned = raw.trim().replace(/[$,\s]/g, '');
    if (cleaned === '' || cleaned === '-') {
      lastEmitted.current = null;
      onChange(null);
      return;
    }
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;
    let clamped = parsed;
    if (min !== undefined) clamped = Math.max(clamped, min);
    if (max !== undefined) clamped = Math.min(clamped, max);
    lastEmitted.current = clamped;
    onChange(clamped);
  };

  const handleBlur = () => {
    const committed = lastEmitted.current;
    const cleaned = text.trim().replace(/[$,\s]/g, '');
    const typed = cleaned === '' || cleaned === '-' ? null : Number(cleaned);
    const agrees = committed === null
      ? typed === null
      : Number.isFinite(typed) && typed === committed;
    if (agrees) {
      if (format && committed !== null) setText(format(committed));
    } else {
      setText(display(committed));
    }
    onCommit?.();
  };

  return { text, handleInput, handleBlur };
}

export function ParamField({
  paramKey, value, globals, onChange, onCommit, testId, placeholder, isOverridden: overriddenProp
}: {
  paramKey: ParamKey;
  value: number | null;
  globals: GlobalParameters;
  onChange: (value: number | null) => void;
  onCommit?: () => void;
  testId?: string;
  placeholder?: string;
  isOverridden?: boolean;
}) {
  const def = PARAMS[paramKey];
  const inherited = inheritedValue(paramKey, globals);
  const isMoney = def.unit === 'dollar';
  const { text, handleInput, handleBlur } = useNumericTextBuffer(value, onChange, {
    min: 0,
    max: def.max,
    format: isMoney ? (v) => `$${v.toLocaleString()}` : undefined,
    onCommit
  });
  const isOverridden = overriddenProp ?? (value !== null && value !== undefined);
  const suffix = def.unit === 'percent' ? '%' : def.unit === 'months' ? 'mo' : null;

  return (
    <div className="flex items-center gap-2">
      {inherited !== null && (
        <span
          title={isOverridden ? 'Overridden for this house' : 'Inherited from global defaults'}
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${isOverridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        />
      )}
      <label className="text-sm text-gray-600 dark:text-gray-300 flex-1 min-w-0 whitespace-nowrap" title={def.hint}>
        {def.label}
      </label>
      <input
        type="text"
        inputMode="decimal"
        data-testid={testId ?? (def.unit === 'percent' ? `rate-field-${def.label}` : `param-${paramKey}`)}
        className={`border rounded p-1 text-sm text-right shrink-0 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 ${isMoney ? 'w-24' : 'w-14'} ${isOverridden ? 'border-blue-400 dark:border-blue-500' : 'border-gray-300 dark:border-gray-600'}`}
        placeholder={placeholder ?? (inherited !== null ? String(inherited) : (def.placeholder ?? ''))}
        value={text}
        onChange={(event) => handleInput(event.target.value)}
        onBlur={handleBlur}
      />
      {suffix && <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0 w-4">{suffix}</span>}
    </div>
  );
}

export function GlobalNumberField({
  id, label, value, onChange, max, suffix = '%', placeholder
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  max?: number;
  suffix?: string | null;
  placeholder?: string;
}) {
  const { text, handleInput, handleBlur } = useNumericTextBuffer(value, onChange, { min: 0, max });
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="mb-1 text-xs leading-tight text-gray-600 dark:text-gray-400 min-h-[2rem] flex items-end">{label}</label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          className="w-full rounded border border-gray-300 dark:border-gray-600 p-2 pr-8 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
          placeholder={placeholder}
          value={text}
          onChange={(event) => handleInput(event.target.value)}
          onBlur={handleBlur}
        />
        {suffix && <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 dark:text-gray-500">{suffix}</span>}
      </div>
    </div>
  );
}

export function StatChip({ label, longLabel, formula, formulaNote, value, tone = 'neutral', testId }: {
  label: string;
  longLabel: string;
  formula: string;
  formulaNote?: string;
  value: string;
  tone?: StatTone;
  testId?: string;
}) {
  return (
    <div className="relative flex flex-col min-w-0">
      <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500">
        <span className="truncate">{label}</span>
        <BoundedTooltip
          label={`${longLabel} formula`}
          content={(
            <>
              <span className="block font-semibold text-white">{longLabel}</span>
              <span className="mt-1 block rounded bg-white/10 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-gray-100">{formula}</span>
              {formulaNote && <span className="mt-1.5 block text-gray-300">{formulaNote}</span>}
            </>
          )}
        >
          <button
            type="button"
            aria-label={`How ${longLabel} is calculated`}
            className="shrink-0 rounded-full text-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-1 focus-visible:ring-violet-500 dark:text-gray-500 dark:hover:text-gray-300"
          >
            <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-9a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1Zm0-3.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" clipRule="evenodd" />
            </svg>
          </button>
        </BoundedTooltip>
      </span>
      <span data-testid={testId} className={`text-sm font-semibold tabular-nums truncate ${TONE_CLASSES[tone]}`}>{value}</span>
    </div>
  );
}

export function ReadOnlyRowValue({ value }: { value: string }) {
  return <span className="flex-1 min-w-0 text-sm text-right tabular-nums text-gray-700 dark:text-gray-300 truncate">{value}</span>;
}

export function DropdownArrow({ isOpen }: { isOpen: boolean }) {
  return (
    <svg
      className={`w-6 h-6 transform transition-transform duration-200 ${isOpen ? 'rotate-180' : ''} text-black dark:text-gray-200`}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );
}
