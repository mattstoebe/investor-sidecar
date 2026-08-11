import { parseMoney } from './analysis';

export const EM_DASH = '\u2014';

export const formatMoney = (value: number) =>
  value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatPercent = (value: number | null, digits = 1) =>
  value === null || !Number.isFinite(value) ? EM_DASH : `${value.toFixed(digits)}%`;

export const displayPrice = (raw: string | number | null | undefined) => {
  const parsed = parseMoney(raw);
  if (parsed !== null) return `$${parsed.toLocaleString()}`;
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  return text || EM_DASH;
};
