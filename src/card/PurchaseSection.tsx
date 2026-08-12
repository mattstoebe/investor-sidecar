import type { DownPaymentMode } from '../analysis';
import { ParamField } from '../fields';
import { displayPrice, formatMoney } from '../format';
import type { GlobalParameters, House, ParamKey } from '../types';

interface TextBuffer {
  text: string;
  handleInput: (raw: string) => void;
  handleBlur: () => void;
}

/** Acquisition inputs and the resolved financing values they produce. */
export default function PurchaseSection({
  house,
  houseKey,
  globalParams,
  valueAt,
  setParam,
  commit,
  resolvedDownPaymentMode,
  downPaymentIsOverridden,
  localDownPaymentDollars,
  downPaymentDollarBuffer,
  financing,
  summary,
  changeDownPaymentMode,
  resetDownPayment
}: {
  house: House;
  houseKey: string;
  globalParams: GlobalParameters;
  valueAt: (key: ParamKey) => number | null;
  setParam: (key: ParamKey, value: number | null) => void;
  commit: () => Promise<void>;
  resolvedDownPaymentMode: DownPaymentMode;
  downPaymentIsOverridden: boolean;
  localDownPaymentDollars: number | null;
  downPaymentDollarBuffer: TextBuffer;
  financing: {
    downPayment: number;
    effectiveDownPaymentPercent: number;
    price: number;
    monthlyDebt: number;
  } | null;
  summary: { label: string; totalCashInvested: number } | null;
  changeDownPaymentMode: (mode: DownPaymentMode) => void;
  resetDownPayment: () => void;
}) {
  return (
    <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-3">
      <ParamField
        paramKey="price"
        value={valueAt('price')}
        globals={globalParams}
        onChange={(value) => setParam('price', value)}
        onCommit={commit}
        testId="purchase-price-field"
        placeholder={displayPrice(house.price)}
      />
      <div className="space-y-2 rounded-md border border-gray-200 p-2.5 dark:border-gray-700" data-testid="down-payment-control">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span
              title={downPaymentIsOverridden ? 'Overridden for this house' : 'Inherited from global defaults'}
              className={`h-1.5 w-1.5 rounded-full ${downPaymentIsOverridden ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
            />
            Down payment
          </span>
          <div className="flex rounded bg-gray-100 p-0.5 dark:bg-gray-900" role="group" aria-label="Down payment input mode">
            {(['percent', 'dollars'] as DownPaymentMode[]).map((inputMode) => (
              <button
                key={inputMode}
                type="button"
                data-testid={`down-payment-mode-${inputMode}`}
                aria-pressed={resolvedDownPaymentMode === inputMode}
                className={`min-w-8 rounded px-2 py-1 text-xs font-medium ${resolvedDownPaymentMode === inputMode
                  ? 'bg-blue-600 text-white shadow-sm dark:bg-blue-500 dark:text-white'
                  : 'text-gray-500 dark:text-gray-400'}`}
                onClick={() => changeDownPaymentMode(inputMode)}
              >
                {inputMode === 'percent' ? '%' : '$'}
              </button>
            ))}
          </div>
        </div>

        {resolvedDownPaymentMode === 'percent' ? (
          <ParamField paramKey="percentDown" value={valueAt('percentDown')} globals={globalParams}
            onChange={(value) => setParam('percentDown', value)} onCommit={commit} />
        ) : (
          <div className="flex items-center gap-2">
            <label className="flex-1 text-sm text-gray-600 dark:text-gray-300" htmlFor={`down-payment-dollars-${houseKey}`}>
              Cash amount
            </label>
            <input
              id={`down-payment-dollars-${houseKey}`}
              data-testid="down-payment-dollars"
              type="text"
              inputMode="decimal"
              aria-label="Down payment cash amount"
              className={`w-28 rounded border bg-white p-1 text-right text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:bg-gray-700 dark:text-gray-100 ${localDownPaymentDollars !== null
                ? 'border-blue-400 dark:border-blue-500'
                : 'border-gray-300 dark:border-gray-600'}`}
              placeholder={`$${globalParams.downPaymentDollars.toLocaleString()}`}
              value={downPaymentDollarBuffer.text}
              onChange={(event) => downPaymentDollarBuffer.handleInput(event.target.value)}
              onBlur={downPaymentDollarBuffer.handleBlur}
            />
          </div>
        )}

        {financing && (
          <div className="grid grid-cols-3 gap-2 border-t border-gray-100 pt-2 text-[11px] dark:border-gray-700">
            <div><span className="block text-gray-400">Actual down</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(financing.downPayment).toLocaleString()} · {financing.effectiveDownPaymentPercent.toFixed(1)}%</span></div>
            <div><span className="block text-gray-400">Loan</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(Math.max(financing.price - financing.downPayment, 0)).toLocaleString()}</span></div>
            <div><span className="block text-gray-400">Monthly debt</span><span className="tabular-nums text-gray-700 dark:text-gray-200">${Math.round(financing.monthlyDebt).toLocaleString()}</span></div>
          </div>
        )}
        {downPaymentIsOverridden && (
          <button type="button" className="text-xs text-blue-600 hover:underline dark:text-blue-400" onClick={resetDownPayment}>
            Use global down payment
          </button>
        )}
      </div>
      <ParamField paramKey="interestRate" value={valueAt('interestRate')} globals={globalParams}
        onChange={(value) => setParam('interestRate', value)} onCommit={commit} />
      <ParamField
        paramKey="additionalCashInvestment"
        value={valueAt('additionalCashInvestment') === 0 ? null : valueAt('additionalCashInvestment')}
        globals={globalParams}
        onChange={(value) => setParam('additionalCashInvestment', value ?? 0)}
        onCommit={commit}
        testId="additional-cash-field"
      />
      {summary && (
        <p className="text-xs text-gray-400 dark:text-gray-500 pt-1">
          {summary.label}: ${formatMoney(summary.totalCashInvested)}
        </p>
      )}
    </div>
  );
}
