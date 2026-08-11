import type { OperatingBreakdown } from '../analysis';
import { ParamField } from '../fields';
import { formatMoney, formatPercent } from '../format';
import type { GlobalParameters, ParamKey } from '../types';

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
  commit
}: {
  operating: OperatingBreakdown | null;
  financing: FinancingBreakdown | null;
  analysisReason: string | null;
  globalParams: GlobalParameters;
  valueAt: (key: ParamKey) => number | null;
  setParam: (key: ParamKey, value: number | null) => void;
  commit: () => Promise<void>;
}) {
  if (!operating || !financing) {
    return (
      <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600">
        <p className="text-sm text-amber-700 dark:text-amber-300">{analysisReason}</p>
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
        <ParamField paramKey="propertyTaxRate" value={valueAt('propertyTaxRate')} globals={globalParams}
          onChange={(value) => setParam('propertyTaxRate', value)} onCommit={commit} />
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
