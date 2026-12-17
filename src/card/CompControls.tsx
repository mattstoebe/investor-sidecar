import { useId, useState } from 'react';
import { compListingLinks } from '../../public/scripts/comp-dedupe.js';
import { averageRent } from '../rent-values';
import { displayPrice } from '../format';
import type { Comp } from '../types';

export type CompSearchSource = 'redfin' | 'zillow' | 'homes';

const SITE_NAMES: Record<CompSearchSource, string> = {
  redfin: 'Redfin',
  zillow: 'Zillow',
  homes: 'Homes.com'
};

const SOURCES: Array<{ id: CompSearchSource; label: string; className: string }> = [
  { id: 'redfin', label: 'Redfin', className: 'text-red-600 dark:text-red-400' },
  { id: 'zillow', label: 'Zillow', className: 'text-blue-600 dark:text-blue-400' },
  { id: 'homes', label: 'Homes.com', className: 'text-emerald-600 dark:text-emerald-400' }
];

const compKey = (comp: Comp) => [
  comp.source,
  comp.propertyID,
  comp.kind,
  comp.kind === 'rent' ? (comp.unitGroupId ?? '') : ''
].join(':').replace(/:$/, '');

export function CompSummary({ comps, onPick, onRemove, defaultStatistic = 'median' }: {
  comps: Comp[];
  onPick: (amount: number) => void;
  onRemove: (comp: Comp) => void;
  defaultStatistic?: 'average' | 'median';
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (comps.length === 0) return null;

  const amounts = [...comps.map((comp) => comp.amount)].sort((a, b) => a - b);
  const mid = Math.floor(amounts.length / 2);
  const median = amounts.length % 2 === 1 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
  const average = averageRent(amounts) ?? 0;
  const suggested = defaultStatistic === 'average' ? average : Math.round(median);
  const sorted = [...comps].sort((a, b) => b.amount - a.amount);

  return (
    <div className="mt-1 space-y-1.5" data-testid="comp-list">
      <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          className="flex min-w-0 items-center gap-1 rounded py-0.5 hover:text-gray-700 dark:hover:text-gray-200"
          onClick={() => setExpanded((current) => !current)}
        >
          <svg aria-hidden="true" className={`h-3 w-3 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M7.21 4.23a.75.75 0 0 1 1.06-.02l5.25 5a.75.75 0 0 1 0 1.08l-5.25 5a.75.75 0 1 1-1.04-1.08L11.91 9.75 7.23 5.29a.75.75 0 0 1-.02-1.06Z" clipRule="evenodd" />
          </svg>
          <span>{comps.length} comp{comps.length === 1 ? '' : 's'} · {defaultStatistic} ${suggested.toLocaleString()}{amounts.length >= 2 && <> · {displayPrice(amounts[0])} to {displayPrice(amounts[amounts.length - 1])}</>}</span>
        </button>
        <button type="button" className="shrink-0 text-blue-600 hover:underline dark:text-blue-400" onClick={() => onPick(suggested)}>
          Use {defaultStatistic}
        </button>
      </div>
      {expanded && (
        <div id={listId} className="space-y-1" data-testid="comp-list-rows">
          {sorted.map((comp) => (
            <div key={compKey(comp)} className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1 py-1 text-left text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                aria-label={`Use comp ${comp.address} at $${comp.amount.toLocaleString()}${comp.kind === 'rent' ? ' per month' : ''}`}
                title={comp.kind === 'rent' ? 'Use this comp as the selected rent' : 'Use this comp as the selected value'}
                onClick={() => onPick(comp.amount)}
              >
                <span className="truncate text-purple-600 dark:text-purple-400">{comp.address}</span>
                <span className="shrink-0 tabular-nums">
                  ${comp.amount.toLocaleString()}{comp.kind === 'rent' ? '/mo' : ''}
                  {comp.amountLabel === 'list' ? ' (active list)' : ''}
                  {comp.amountLabel === 'last-list' ? ' (last list)' : ''}
                  {comp.amountLabel === 'sold' ? ' (sold)' : ''}
                </span>
              </button>
              <div className="flex shrink-0 items-center">
                {compListingLinks(comp).map((link: NonNullable<Comp['listingLinks']>[number]) => (
                  <a
                    key={`${link.source}:${link.url}`}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open comp listing ${comp.address} on ${SITE_NAMES[link.source]}`}
                    title={`Open on ${SITE_NAMES[link.source]}`}
                    className="inline-flex items-center gap-0.5 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200"
                  >
                    <span className="text-[9px] font-semibold uppercase">{link.source[0]}</span>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                ))}
              </div>
              <button
                type="button"
                aria-label={`Remove comp ${comp.address}`}
                title="Remove comp"
                className="shrink-0 rounded p-1 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                onClick={() => onRemove(comp)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CompSearchLinks({ kind, onStart, contextLabel, testIdSuffix = '', demoHighlighted = false }: {
  kind: 'rent' | 'sold';
  onStart: (source: CompSearchSource) => void;
  contextLabel?: string;
  testIdSuffix?: string;
  demoHighlighted?: boolean;
}) {
  const label = kind === 'rent' ? 'rent' : 'sale';
  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 text-xs ${demoHighlighted
        ? 'rounded-md ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800'
        : ''}`}
      aria-label={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on a site`}
    >
      {SOURCES.map((source) => (
        <button
          key={source.id}
          type="button"
          title={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on ${source.label}`}
          aria-label={`Find ${label} comps${contextLabel ? ` for ${contextLabel}` : ''} on ${source.label}`}
          data-testid={`find-${label}-comps-${source.id}${testIdSuffix}`}
          className={`rounded border border-gray-200 bg-gray-100 px-2 py-1 font-medium transition-colors hover:border-gray-300 hover:bg-gray-200 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 ${source.className}`}
          onClick={() => onStart(source.id)}
        >
          {source.label}
        </button>
      ))}
    </div>
  );
}
