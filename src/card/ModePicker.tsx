import { useMemo, useState } from 'react';
import { TONE_CLASSES } from '../metrics';
import { hasMultipleModes, missingRequirement, MODE_IDS, MODES, resolveMode } from '../modes';
import type { ModeOverrides } from '../modes';
import type { GlobalParameters, House, ModeId } from '../types';

const SHORT_PROMPT: Record<string, string> = {
  monthlyRent: 'needs rent',
  arv: 'needs ARV'
};

/** Strategy picker and lazy headline previews for one property card. */
export default function ModePicker({ house, globalParams, overrides, onPick }: {
  house: House;
  globalParams: GlobalParameters;
  overrides: ModeOverrides;
  onPick: (mode: ModeId | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const resolved = resolveMode(house.localParams?.mode ?? null, globalParams.mode);

  const previews = useMemo(() => {
    if (!open) return null;
    return MODE_IDS.map((id) => {
      const missing = missingRequirement(id, overrides);
      if (missing) return { id, headline: SHORT_PROMPT[missing] ?? 'needs input', ready: false };
      const result = MODES[id].analyze({
        house: { price: house.price, hoa: house.hoa, sqft: house.sqft },
        overrides,
        globals: globalParams
      });
      if (!result.ok) return { id, headline: '—', ready: false };
      const metric = MODES[id].metrics.find((candidate) => candidate.key === MODES[id].defaultMetrics[0]);
      return {
        id,
        headline: metric ? metric.format(result.analysis.detail) : '—',
        tone: metric ? metric.tone(result.analysis.detail) : undefined,
        ready: true
      };
    });
  }, [open, house.price, house.hoa, house.sqft, overrides, globalParams]);

  if (!hasMultipleModes) return null;

  return (
    <div>
      <button
        type="button"
        data-testid="mode-chip"
        aria-label={`${MODES[resolved.value].label} — ${resolved.overridden ? 'Chosen for this house' : 'Inherited from global defaults'}`}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-gray-300 px-2 py-0.5 text-xs text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
        onClick={() => setOpen(!open)}
      >
        <span
          title={resolved.overridden ? 'Chosen for this house' : 'Inherited from global defaults'}
          className={`h-1.5 w-1.5 rounded-full ${resolved.overridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        />
        {MODES[resolved.value].label}
        <span className="text-gray-400">{open ? '▴' : '▾'}</span>
      </button>

      {open && previews && (
        <div className="mt-2">
          <div className="grid grid-cols-3 gap-1.5">
            {previews.map((preview) => {
              const selected = preview.id === resolved.value;
              return (
                <button
                  key={preview.id}
                  type="button"
                  data-testid={`mode-tile-${preview.id}`}
                  aria-pressed={selected}
                  className={`rounded border p-1.5 text-left transition-colors ${selected
                    ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950'
                    : 'border-gray-300 bg-white hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700'}`}
                  onClick={() => { onPick(preview.id); setOpen(false); }}
                >
                  <span className="block truncate text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500">
                    {MODES[preview.id].label}
                  </span>
                  <span className={`block truncate text-sm font-semibold tabular-nums ${preview.ready && preview.tone
                    ? TONE_CLASSES[preview.tone]
                    : 'text-gray-400 dark:text-gray-500'}`}
                  >
                    {preview.headline}
                  </span>
                </button>
              );
            })}
          </div>
          {resolved.overridden && (
            <button
              type="button"
              data-testid="mode-reset"
              className="mt-1.5 text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400"
              onClick={() => { onPick(null); setOpen(false); }}
            >
              Reset to inherited
            </button>
          )}
        </div>
      )}
    </div>
  );
}
