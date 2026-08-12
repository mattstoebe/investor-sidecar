import { CARD_METRIC_COUNT } from '../metrics';
import type { MetricKey } from '../metrics';
import { MODES } from '../modes';
import type { ModeId } from '../types';

/** Fixed-size metric picker shared by global settings and individual cards. */
export default function MetricSelects({ mode, selected, onChange, idPrefix = 'cardMetric', ariaPrefix = 'Card metric' }: {
  mode: ModeId;
  selected: MetricKey[];
  onChange: (metrics: MetricKey[]) => void;
  idPrefix?: string;
  ariaPrefix?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: CARD_METRIC_COUNT }, (_, slot) => (
        <select
          key={slot}
          id={`${idPrefix}${slot}Input`}
          aria-label={`${ariaPrefix} ${slot + 1}`}
          className="rounded border border-gray-300 bg-white p-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          value={selected[slot]}
          onChange={(event) => {
            const next = [...selected];
            const chosen = event.target.value as MetricKey;
            const existing = next.indexOf(chosen);
            if (existing !== -1) next[existing] = next[slot];
            next[slot] = chosen;
            onChange(next);
          }}
        >
          {MODES[mode].metrics.map((metric) => <option key={metric.key} value={metric.key}>{metric.longLabel}</option>)}
        </select>
      ))}
    </div>
  );
}
