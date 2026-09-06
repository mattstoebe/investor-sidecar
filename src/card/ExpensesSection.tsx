import { useId } from 'react';
import type { OperatingBreakdown } from '../analysis';
import { ParamField } from '../fields';
import { formatMoney, formatPercent } from '../format';
import type { PropertyTaxResolution } from '../listing-tax';
import type { PropertyTaxBaseline } from '../property-tax-baselines';
import type { GlobalParameters, ParamKey, TaxHistoryEntry, TaxValueSource } from '../types';

export interface FinancingBreakdown {
  costs: Array<{ label: string; value: number }>;
  headline: { label: string; value: number };
  returns: Array<{ label: string; text: string }>;
}

const Line = ({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) => (
  <div className="flex items-center justify-between gap-3">
    <span className={`text-sm ${muted ? 'text-gray-500 dark:text-gray-400' : 'text-gray-600 dark:text-gray-300'}`}>{label}</span>
    <span className={`text-sm tabular-nums shrink-0 ${muted ? 'text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-200'}`}>{value}</span>
  </div>
);

/** Operating waterfall shared by rental and stabilized BRRRR cards. */
export default function ExpensesSection({
  operating,
  financing,
  analysisReason,
  globalParams,
  valueAt,
  setParam,
  commit,
  taxResolution,
  taxValueSource,
  taxBaseline,
  taxRateValue,
  taxRateIsOverridden,
  taxHistoryOptions,
  taxHistoryYear,
  onTaxValueSourceChange,
  onTaxHistoryYearChange,
  onPropertyTaxRateChange,
  demoHighlighted = false
}: {
  operating: OperatingBreakdown | null;
  financing: FinancingBreakdown | null;
  analysisReason: string | null;
  globalParams: GlobalParameters;
  valueAt: (key: ParamKey) => number | null;
  setParam: (key: ParamKey, value: number | null) => void;
  commit: () => Promise<void>;
  taxResolution: PropertyTaxResolution;
  taxValueSource: TaxValueSource;
  taxBaseline: PropertyTaxBaseline | null;
  taxRateValue: number | null;
  taxRateIsOverridden: boolean;
  taxHistoryOptions: TaxHistoryEntry[];
  taxHistoryYear: number | null;
  onTaxValueSourceChange: (value: TaxValueSource) => void;
  onTaxHistoryYearChange: (year: number) => void;
  onPropertyTaxRateChange: (value: number | null) => void;
  demoHighlighted?: boolean;
}) {
  const taxBasisId = useId();
  const taxYearId = useId();
  const taxControls = (
    <div className={`space-y-2 rounded-md border border-gray-200 p-3 dark:border-gray-700 ${demoHighlighted
      ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-gray-800' : ''}`}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={taxBasisId} className="text-sm font-medium text-gray-700 dark:text-gray-200">
          Tax basis
        </label>
        <select
          id={taxBasisId}
          aria-label="Property tax basis"
          value={taxValueSource}
          onChange={(event) => onTaxValueSourceChange(event.target.value as TaxValueSource)}
          className="min-w-0 max-w-[65%] rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="zip" disabled={!taxBaseline}>
            {taxBaseline ? 'Underwriting estimate' : 'Underwriting estimate (unavailable)'}
          </option>
          <option value="rate">Manual rate</option>
          <option value="history" disabled={taxHistoryOptions.length === 0}>Paid history (not post-sale)</option>
        </select>
      </div>
      {taxValueSource === 'history' && taxHistoryOptions.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={taxYearId} className="text-sm text-gray-600 dark:text-gray-300">Paid tax year</label>
          <select
            id={taxYearId}
            aria-label="Paid property tax year"
            value={taxHistoryYear ?? taxHistoryOptions[0].year}
            onChange={(event) => onTaxHistoryYearChange(Number(event.target.value))}
            className="min-w-0 max-w-[65%] rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
          >
            {taxHistoryOptions.map((entry) => (
              <option key={entry.year} value={entry.year}>{entry.year} · ${formatMoney(entry.annualAmount ?? 0)}</option>
            ))}
          </select>
        </div>
      )}
      <p className={`text-xs ${taxResolution.source === 'paid-history'
        ? 'font-medium text-amber-700 dark:text-amber-300'
        : taxResolution.source === 'missing'
          ? 'text-red-600 dark:text-red-400'
          : 'text-gray-500 dark:text-gray-400'}`}>
        Using: {taxResolution.label}
      </p>
      {taxValueSource === 'zip' && taxBaseline && (
        <div className="space-y-1 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
          {(taxBaseline.evidence ?? []).map((evidence, index) => (
            <div key={`${evidence.geography}-${evidence.geographyLabel}-${evidence.sourceLabel}`}
              className="flex items-start justify-between gap-2">
              <span>
                {index === (taxBaseline.evidence ?? []).indexOf(taxBaseline.selectedEvidence!)
                  ? 'Using · ' : ''}
                {evidence.geographyLabel} · {evidence.sourceLabel}
              </span>
              <a href={evidence.sourceUrl} target="_blank" rel="noreferrer"
                className="shrink-0 font-medium text-blue-600 hover:underline dark:text-blue-400"
                title={evidence.matchDetail}>
                {(evidence.effectiveRate * 100).toFixed(2)}%
              </a>
            </div>
          ))}
          {(!taxBaseline.evidence || taxBaseline.evidence.length === 0) && (
            <p>ZIP {taxBaseline.zip} paid-tax baseline: {(taxBaseline.effectiveRate * 100).toFixed(2)}%</p>
          )}
          {(taxBaseline.matchNotes ?? []).map((note) => <p key={note}>{note}</p>)}
          <p>Highest matched baseline applied to purchase price · not an assessor quote</p>
        </div>
      )}
      <ParamField paramKey="propertyTaxRate" value={taxRateValue} globals={globalParams}
        isOverridden={taxRateIsOverridden}
        onChange={onPropertyTaxRateChange} onCommit={commit} />
    </div>
  );

  if (!operating || !financing) {
    return (
      <div className="mt-4 space-y-3 pl-4 border-l-2 border-gray-200 dark:border-gray-600">
        {analysisReason && <p className="text-sm text-amber-700 dark:text-amber-300">{analysisReason}</p>}
        {taxResolution.annualAmount !== null && (
          <Line label="Property Tax" value={`$${formatMoney(taxResolution.annualAmount / 12)}`} />
        )}
        {taxControls}
        <ParamField paramKey="insuranceRate" value={valueAt('insuranceRate')} globals={globalParams}
          onChange={(value) => setParam('insuranceRate', value)} onCommit={commit} />
      </div>
    );
  }

  return (
    <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-5">
      <div className="space-y-1.5">
        <Line label="Gross Rent" value={`$${formatMoney(operating.grossMonthlyRent)}`} />
        <Line label="Vacancy Loss" value={`-$${formatMoney(operating.vacancyLoss)}`} muted />
        <ParamField paramKey="vacancyRate" value={valueAt('vacancyRate')} globals={globalParams}
          onChange={(value) => setParam('vacancyRate', value)} onCommit={commit} />
        <div className="flex items-center justify-between gap-3 pt-1 border-t border-gray-200 dark:border-gray-700">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Effective income</span>
          <span className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-200 shrink-0">${formatMoney(operating.effectiveMonthlyIncome)}</span>
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Operating expenses</span>
        <Line label="Property Tax" value={`$${formatMoney(operating.propertyTax)}`} />
        {taxControls}
        <Line label="Insurance" value={`$${formatMoney(operating.insurance)}`} />
        <ParamField paramKey="insuranceRate" value={valueAt('insuranceRate')} globals={globalParams}
          onChange={(value) => setParam('insuranceRate', value)} onCommit={commit} />
        {operating.hoa > 0 && <Line label="HOA" value={`$${formatMoney(operating.hoa)}`} />}
        <Line label="Maintenance" value={`$${formatMoney(operating.maintenance)}`} />
        <ParamField paramKey="maintenanceRate" value={valueAt('maintenanceRate')} globals={globalParams}
          onChange={(value) => setParam('maintenanceRate', value)} onCommit={commit} />
        <Line label="CapEx reserve" value={`$${formatMoney(operating.capEx)}`} />
        <ParamField paramKey="capExRate" value={valueAt('capExRate')} globals={globalParams}
          onChange={(value) => setParam('capExRate', value)} onCommit={commit} />
        <Line label="Management" value={`$${formatMoney(operating.management)}`} />
        <ParamField paramKey="managementRate" value={valueAt('managementRate')} globals={globalParams}
          onChange={(value) => setParam('managementRate', value)} onCommit={commit} />
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-gray-200 dark:border-gray-700">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Net operating income</span>
        <span className="text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-100">
          ${formatMoney(operating.monthlyNOI)}<span className="text-gray-400 dark:text-gray-500 font-normal"> ({formatPercent(operating.capRate)} cap)</span>
        </span>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">Financing</span>
        {financing.costs.map((line) => <Line key={line.label} label={line.label} value={`$${formatMoney(line.value)}`} />)}
      </div>

      <div className="space-y-1 pt-2 border-t border-gray-200 dark:border-gray-700">
        <div className="flex justify-between items-center">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{financing.headline.label}</span>
          <span className="text-sm font-semibold tabular-nums text-gray-800 dark:text-gray-100">${formatMoney(financing.headline.value)}</span>
        </div>
        {financing.returns.map((line) => <Line key={line.label} label={line.label} value={line.text} muted />)}
      </div>
    </div>
  );
}
