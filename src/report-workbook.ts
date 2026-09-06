import { parseMoney } from './analysis';
import { paidTaxHistoryOptions, resolvePropertyTax } from './listing-tax';
import { resolveMode } from './modes';
import { propertyTaxBaselineFor } from './property-tax-baselines';
import type { PropertyTaxBaselines } from './property-tax-baselines';
import type { Comp, GlobalParameters, House, ModeId } from './types';
import { grossUnitRent, rentUnitGroupLabel } from './unit-rents';
import type { CellObject, WorkBook, WorkSheet } from 'xlsx';
import type * as ExcelJS from 'exceljs';

type XlsxUtils = typeof import('xlsx').utils;

type FormulaValue = {
  formula: string;
  resultType?: 'number' | 'string';
  numberFormat?: string;
};

type LinkValue = {
  text: string;
  target: string;
  tooltip?: string;
};

type ReportValue = string | number | null | FormulaValue | LinkValue;

type UnitRow = {
  label: string;
  quantity: number;
  beds: number | null;
  baths: number | null;
  monthlyRent: number;
};

type PropertyInputs = {
  price: number;
  grossRent: number;
  annualTax: number | null;
  taxBasis: 'Underwriting estimate' | 'Manual rate' | 'Paid history';
  taxRate: number | null;
  taxRateLabel: string;
  taxBaselineNote: string | null;
  paidTaxYear: number | null;
  paidAnnualTax: number | null;
  estimatedAnnualTax: number | null;
  insuranceRate: number;
  hoa: number;
  closingRate: number;
  additionalCash: number;
  arv: number | null;
  rehab: number | null;
  holdMonths: number;
  units: number;
  downPayment: number;
  interestRate: number;
  vacancyRate: number;
  maintenanceRate: number;
  capExRate: number;
  managementRate: number;
  pmiRate: number;
  sellingRate: number;
  maoRate: number;
  refiLtv: number;
  refiRate: number;
  refiCostRate: number;
  seasoningMonths: number;
  selectedMode: ModeId;
  unitRows: UnitRow[];
};

type PropertyLayout = {
  comparisonSection: number;
  comparisonHeader: number;
  rentalComparison: number;
  flipComparison: number;
  brrrrComparison: number;
  rentalStart: number;
  flipStart: number;
  brrrrStart: number;
  compsStart: number;
  checksStart: number;
  lastRow: number;
};

type PropertyReport = {
  house: House;
  sheetName: string;
  inputs: PropertyInputs;
  layout: PropertyLayout;
};

const COLORS = {
  navy: '172554',
  white: 'FFFFFF',
  black: '111827',
  gray: '6B7280',
  grayDark: '374151',
  grayLight: 'F3F4F6',
  border: 'D1D5DB',
  blue: '0000FF',
  blueLink: '0563C1',
  blueFill: 'DBEAFE',
  green: '15803D',
  greenFill: 'DCFCE7',
  red: 'B91C1C',
  redFill: 'FEE2E2',
  amber: 'B45309',
  amberFill: 'FEF3C7'
};

const MONEY = '$#,##0;[Red]($#,##0);-';
const PERCENT = '0.0%;[Red](0.0%);-';
const MULTIPLE = '0.00x;[Red](0.00x);-';
const COUNT = '#,##0;[Red](#,##0);-';

const thinBorder = {
  top: { style: 'thin', color: { rgb: COLORS.border } },
  bottom: { style: 'thin', color: { rgb: COLORS.border } },
  left: { style: 'thin', color: { rgb: COLORS.border } },
  right: { style: 'thin', color: { rgb: COLORS.border } }
};

const styles = {
  title: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.navy } },
    font: { bold: true, color: { rgb: COLORS.white }, sz: 18 },
    alignment: { vertical: 'center' }
  },
  section: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.navy } },
    font: { bold: true, color: { rgb: COLORS.white } },
    alignment: { vertical: 'center' }
  },
  header: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.navy } },
    font: { bold: true, color: { rgb: COLORS.white } },
    alignment: { vertical: 'center', wrapText: true },
    border: thinBorder
  },
  label: {
    font: { bold: true, color: { rgb: COLORS.grayDark } },
    alignment: { vertical: 'center' }
  },
  input: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.blueFill } },
    font: { color: { rgb: COLORS.blue } },
    alignment: { vertical: 'center' },
    border: thinBorder,
    protection: { locked: false }
  },
  output: {
    font: { color: { rgb: COLORS.black } },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  linked: {
    font: { color: { rgb: '008000' } },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  link: {
    font: { color: { rgb: COLORS.blueLink }, underline: true },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  ready: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.greenFill } },
    font: { bold: true, color: { rgb: COLORS.green } },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  missing: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.redFill } },
    font: { bold: true, color: { rgb: COLORS.red } },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  cardLabel: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.grayLight } },
    font: { bold: true, color: { rgb: COLORS.grayDark } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: thinBorder
  },
  cardValue: {
    font: { bold: true, color: { rgb: COLORS.black }, sz: 15 },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: thinBorder
  },
  note: {
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.amberFill } },
    font: { italic: true, color: { rgb: COLORS.amber }, sz: 9 },
    alignment: { vertical: 'center' },
    border: thinBorder
  },
  body: {
    alignment: { vertical: 'center' },
    border: thinBorder
  }
};

const isFormula = (value: ReportValue): value is FormulaValue =>
  typeof value === 'object' && value !== null && 'formula' in value;

const isLink = (value: ReportValue): value is LinkValue =>
  typeof value === 'object' && value !== null && 'target' in value;

const formula = (
  value: string,
  numberFormat?: string,
  resultType: 'number' | 'string' = 'number'
): FormulaValue => ({ formula: value.replace(/^=/, ''), numberFormat, resultType });

const safeLink = (text: string, target: string | null | undefined, tooltip?: string): ReportValue => {
  if (!target) return text;
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return text;
    return { text, target: parsed.href, tooltip };
  } catch {
    return text;
  }
};

const cellFor = (value: ReportValue): CellObject => {
  if (value === null) return { t: 'z' };
  if (typeof value === 'number') return { t: 'n', v: value };
  if (typeof value === 'string') return { t: 's', v: value };
  if (isFormula(value)) {
    return {
      t: value.resultType === 'string' ? 's' : 'n',
      v: value.resultType === 'string' ? '' : 0,
      f: value.formula,
      z: value.numberFormat
    };
  }
  if (isLink(value)) {
    return {
      t: 's',
      v: value.text,
      l: { Target: value.target, Tooltip: value.tooltip },
      s: styles.link
    };
  }
  return { t: 'z' };
};

const put = (
  ws: WorkSheet,
  utils: XlsxUtils,
  row: number,
  column: number,
  value: ReportValue,
  style?: object,
  numberFormat?: string
) => {
  const address = utils.encode_cell({ r: row - 1, c: column - 1 });
  const cell = cellFor(value);
  if (style) cell.s = { ...(cell.s ?? {}), ...style };
  if (numberFormat) cell.z = numberFormat;
  ws[address] = cell;
};

const ensureCell = (ws: WorkSheet, utils: XlsxUtils, row: number, column: number): CellObject => {
  const address = utils.encode_cell({ r: row - 1, c: column - 1 });
  const existing = ws[address] as CellObject | undefined;
  if (existing) return existing;
  const created: CellObject = { t: 'z' };
  ws[address] = created;
  return created;
};

const styleRange = (
  ws: WorkSheet,
  utils: XlsxUtils,
  startRow: number,
  startColumn: number,
  endRow: number,
  endColumn: number,
  style: object,
  numberFormat?: string
) => {
  for (let row = startRow; row <= endRow; row += 1) {
    for (let column = startColumn; column <= endColumn; column += 1) {
      const cell = ensureCell(ws, utils, row, column);
      cell.s = { ...(cell.s ?? {}), ...style };
      if (numberFormat) cell.z = numberFormat;
    }
  }
};

const merge = (
  ws: WorkSheet,
  startRow: number,
  startColumn: number,
  endRow: number,
  endColumn: number
) => {
  ws['!merges'] ??= [];
  ws['!merges'].push({
    s: { r: startRow - 1, c: startColumn - 1 },
    e: { r: endRow - 1, c: endColumn - 1 }
  });
};

const setMerged = (
  ws: WorkSheet,
  utils: XlsxUtils,
  startRow: number,
  startColumn: number,
  endRow: number,
  endColumn: number,
  value: ReportValue,
  style?: object,
  numberFormat?: string
) => {
  merge(ws, startRow, startColumn, endRow, endColumn);
  put(ws, utils, startRow, startColumn, value, style, numberFormat);
  if (style) styleRange(ws, utils, startRow, startColumn, endRow, endColumn, style, numberFormat);
};

const section = (ws: WorkSheet, utils: XlsxUtils, row: number, startColumn: number, endColumn: number, label: string) =>
  setMerged(ws, utils, row, startColumn, row, endColumn, label, styles.section);

const localOrGlobal = (
  house: House,
  globals: GlobalParameters,
  localKey: keyof NonNullable<House['localParams']>,
  globalKey: keyof GlobalParameters
) => {
  const local = house.localParams?.[localKey];
  return typeof local === 'number' ? local : Number(globals[globalKey] ?? 0);
};

const numberFromText = (value: string | number | null | undefined): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
};

const inputsFor = (
  house: House,
  globals: GlobalParameters,
  taxBaselines: PropertyTaxBaselines
): PropertyInputs => {
  const local = house.localParams;
  const price = local?.price ?? parseMoney(house.price) ?? 0;
  const unitConfig = local?.unitRent;
  const unitRows: UnitRow[] = unitConfig?.enabled && unitConfig.groups.length > 0
    ? unitConfig.groups.map((group) => ({
      label: rentUnitGroupLabel(group),
      quantity: group.quantity,
      beds: group.beds,
      baths: group.baths,
      monthlyRent: group.monthlyRent ?? 0
    }))
    : [{
      label: 'Whole property',
      quantity: 1,
      beds: numberFromText(house.beds),
      baths: numberFromText(house.baths),
      monthlyRent: local?.sliderValue ?? 0
    }];
  const grossRent = unitConfig?.enabled ? grossUnitRent(unitConfig.groups) : local?.sliderValue ?? 0;
  const downMode = local?.downPaymentMode
    ?? (typeof local?.percentDown === 'number' ? 'percent' : globals.downPaymentMode);
  const downPayment = downMode === 'dollars'
    ? Math.min(local?.downPaymentDollars ?? globals.downPaymentDollars ?? 0, price)
    : Math.min(price * localOrGlobal(house, globals, 'percentDown', 'percentDown') / 100, price);
  const zipBaseline = propertyTaxBaselineFor(house.address, taxBaselines);
  const taxResolution = resolvePropertyTax({
    tax: house.details?.tax,
    price,
    localRate: local?.propertyTaxRate,
    apiRate: house.apiTaxRate,
    globalRate: globals.propertyTaxRate,
    selection: local?.taxValueSource,
    historyYear: local?.taxHistoryYear,
    zipBaseline,
    zipRateOverride: local?.zipTaxRate
  });
  const historyOptions = paidTaxHistoryOptions(house.details?.tax);
  const paidTax = taxResolution.selection === 'history' && local?.taxHistoryYear !== null
    && local?.taxHistoryYear !== undefined
    ? historyOptions.find((entry) => entry.year === local.taxHistoryYear)
    : historyOptions[0];
  const configuredTaxRate = typeof local?.propertyTaxRate === 'number'
    && local.propertyTaxRate !== house.apiTaxRate ? local.propertyTaxRate
    : typeof globals.propertyTaxRate === 'number' ? globals.propertyTaxRate : null;
  const taxBasis: PropertyInputs['taxBasis'] = taxResolution.selection === 'history'
    ? 'Paid history'
    : taxResolution.selection === 'zip'
      ? 'Underwriting estimate'
      : 'Manual rate';
  const taxRate = taxBasis === 'Underwriting estimate'
    ? typeof local?.zipTaxRate === 'number'
      ? local.zipTaxRate / 100
      : zipBaseline?.effectiveRate ?? null
    : configuredTaxRate === null ? null : configuredTaxRate / 100;
  const estimatedAnnualTax = house.details?.tax?.estimatedAnnualAmount
    ?? (typeof house.details?.tax?.estimatedMonthlyAmount === 'number'
      ? house.details.tax.estimatedMonthlyAmount * 12 : null);
  const annualTax = taxResolution.annualAmount;
  const groupsTotal = unitRows.reduce((total, unit) => total + unit.quantity, 0);

  return {
    price,
    grossRent,
    annualTax,
    taxBasis,
    taxRate,
    taxRateLabel: zipBaseline && taxBasis === 'Underwriting estimate'
      ? `Underwriting estimate (${zipBaseline.selectedEvidence?.geographyLabel
        ?? `ZIP ${zipBaseline.zip}`}${typeof local?.zipTaxRate === 'number' ? ' · edited' : ''})`
      : 'Manual tax rate',
    taxBaselineNote: zipBaseline ? [
      `Underwriting rate: ${(zipBaseline.effectiveRate * 100).toFixed(2)}% (highest matched baseline).`,
      ...(zipBaseline.evidence ?? []).map((evidence) =>
        `${evidence.geographyLabel}: ${(evidence.effectiveRate * 100).toFixed(2)}% · ${evidence.sourceLabel} · ${evidence.asOfLabel} · ${evidence.matchDetail} · ${evidence.sourceUrl}`),
      ...(zipBaseline.matchNotes ?? []),
      'Applied to purchase price; this is a conservative area baseline, not an official assessor quote.'
    ].join('\n') : null,
    paidAnnualTax: paidTax?.annualAmount ?? null,
    paidTaxYear: paidTax?.year ?? null,
    estimatedAnnualTax,
    insuranceRate: localOrGlobal(house, globals, 'insuranceRate', 'insuranceRate') / 100,
    hoa: house.hoa ?? 0,
    closingRate: localOrGlobal(house, globals, 'closingCostRate', 'closingCostRate') / 100,
    additionalCash: local?.additionalCashInvestment ?? 0,
    arv: typeof local?.arv === 'number' && local.arv > 0 ? local.arv : null,
    rehab: typeof local?.rehabBudget === 'number' && local.rehabBudget >= 0 ? local.rehabBudget : null,
    holdMonths: Math.max(1, localOrGlobal(house, globals, 'holdMonths', 'holdMonths')),
    units: Math.max(groupsTotal, 1),
    downPayment,
    interestRate: localOrGlobal(house, globals, 'interestRate', 'interestRate') / 100,
    vacancyRate: localOrGlobal(house, globals, 'vacancyRate', 'vacancyRate') / 100,
    maintenanceRate: localOrGlobal(house, globals, 'maintenanceRate', 'maintenanceRate') / 100,
    capExRate: localOrGlobal(house, globals, 'capExRate', 'capExRate') / 100,
    managementRate: localOrGlobal(house, globals, 'managementRate', 'managementRate') / 100,
    pmiRate: localOrGlobal(house, globals, 'pmiRate', 'pmiRate') / 100,
    sellingRate: localOrGlobal(house, globals, 'sellingCostRate', 'sellingCostRate') / 100,
    maoRate: localOrGlobal(house, globals, 'maoRulePercent', 'maoRulePercent') / 100,
    refiLtv: localOrGlobal(house, globals, 'refiLtv', 'refiLtv') / 100,
    refiRate: localOrGlobal(house, globals, 'refiRate', 'refiRate') / 100,
    refiCostRate: localOrGlobal(house, globals, 'refiCostRate', 'refiCostRate') / 100,
    seasoningMonths: Math.max(0, localOrGlobal(house, globals, 'seasoningMonths', 'seasoningMonths')),
    selectedMode: resolveMode(local?.mode ?? null, globals.mode).value,
    unitRows
  };
};

const strategyLabel = (mode: ModeId) => mode === 'rental' ? 'Rental' : mode === 'flip' ? 'Flip' : 'BRRRR';

// Shared property facts. Everything else lives inside a strategy block.
const FACTS = {
  price: '$C$9',
  tax: '$C$14',
  insurance: '$C$15',
  hoa: '$C$16',
  units: '$C$17'
};

const FACTS_PRICE_ROW = 9;

const RENTAL_INPUT_ROWS = 11;
const RENTAL_OUTPUT_ROWS = 9;
const FLIP_INPUT_ROWS = 9;
const FLIP_OUTPUT_ROWS = 12;
const BRRRR_INPUT_ROWS = 17;
const BRRRR_OUTPUT_ROWS = 16;
const UNIT_MIX_FIRST_ROW = 10;
const UNIT_MIX_MIN_ROWS = 12;
const UNIT_MIX_EXTRA_ROWS = 5;

type ReportSheet = WorkSheet & {
  '!missingInputs'?: number[];
  '!allowZeroInputs'?: number[];
  '!unitMix'?: { startRow: number; endRow: number };
  '!taxBaselineNote'?: string;
};

const requiredReady = (mode: ModeId, inputs: PropertyInputs) => {
  if (inputs.price <= 0 || inputs.annualTax === null || inputs.annualTax < 0) return false;
  if (mode === 'rental') return inputs.grossRent > 0;
  if (mode === 'flip') return Boolean(inputs.arv) && inputs.rehab !== null;
  return inputs.grossRent > 0 && Boolean(inputs.arv) && inputs.rehab !== null;
};

const makeSheetName = (house: House, used: Set<string>) => {
  const firstAddress = (house.address || house.propertyID || 'Property').split(',')[0].trim();
  const cleaned = firstAddress
    .replace(/[\\/?*:]/g, ' ')
    .replace(/\[/g, ' ')
    .replace(/\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Property';
  let candidate = cleaned.slice(0, 31);
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const ending = ` ${suffix}`;
    candidate = `${cleaned.slice(0, 31 - ending.length)}${ending}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

// Section header + rows, plus trailing rows (notes) and one blank separator.
const blockHeight = (inputRows: number, outputRows: number, trailing = 0) =>
  1 + Math.max(inputRows, outputRows) + trailing + 1;

const unitMixEndRow = (inputs: PropertyInputs) =>
  UNIT_MIX_FIRST_ROW - 1 + Math.max(UNIT_MIX_MIN_ROWS, inputs.unitRows.length + UNIT_MIX_EXTRA_ROWS);

const layoutFor = (inputs: PropertyInputs, house: House): PropertyLayout => {
  const unitEnd = unitMixEndRow(inputs);
  const comparisonSection = unitEnd + 4;
  const comparisonHeader = comparisonSection + 1;
  const rentalComparison = comparisonSection + 2;
  const flipComparison = comparisonSection + 3;
  const brrrrComparison = comparisonSection + 4;
  const rentalStart = comparisonSection + 6;
  const flipStart = rentalStart + blockHeight(RENTAL_INPUT_ROWS, RENTAL_OUTPUT_ROWS, 1);
  const brrrrStart = flipStart + blockHeight(FLIP_INPUT_ROWS, FLIP_OUTPUT_ROWS);
  const compsStart = brrrrStart + blockHeight(BRRRR_INPUT_ROWS, BRRRR_OUTPUT_ROWS);
  const rentCount = (house.comps ?? []).filter((comp) => comp.kind === 'rent').length;
  const saleCount = (house.comps ?? []).filter((comp) => comp.kind === 'sold').length;
  const compRows = Math.max(3, rentCount, saleCount);
  const checksStart = compsStart + compRows + 4;
  return {
    comparisonSection,
    comparisonHeader,
    rentalComparison,
    flipComparison,
    brrrrComparison,
    rentalStart,
    flipStart,
    brrrrStart,
    compsStart,
    checksStart,
    lastRow: checksStart + 4
  };
};

const writeInputRow = (
  ws: WorkSheet,
  utils: XlsxUtils,
  row: number,
  label: string,
  value: ReportValue,
  numberFormat?: string,
  valueStyle: object = styles.input
) => {
  setMerged(ws, utils, row, 1, row, 2, label, styles.label);
  setMerged(ws, utils, row, 3, row, 4, value, valueStyle, numberFormat);
};

const unitMixHasEntriesExpression = (inputs: PropertyInputs) => {
  const end = unitMixEndRow(inputs);
  return `SUMPRODUCT(--((($F$${UNIT_MIX_FIRST_ROW}:$F$${end}<>"")+($G$${UNIT_MIX_FIRST_ROW}:$G$${end}<>"")+($H$${UNIT_MIX_FIRST_ROW}:$H$${end}<>"")+($I$${UNIT_MIX_FIRST_ROW}:$I$${end}<>"")+($J$${UNIT_MIX_FIRST_ROW}:$J$${end}<>""))>0))>0`;
};

const unitMixIncompleteExpression = (inputs: PropertyInputs) => {
  const end = unitMixEndRow(inputs);
  const first = UNIT_MIX_FIRST_ROW;
  return `SUMPRODUCT(--((($F$${first}:$F$${end}<>"")+($G$${first}:$G$${end}<>"")+($H$${first}:$H$${end}<>"")+($I$${first}:$I$${end}<>"")+($J$${first}:$J$${end}<>""))>0),--((($F$${first}:$F$${end}="")+NOT(ISNUMBER($G$${first}:$G$${end}))+($G$${first}:$G$${end}<=0)+NOT(ISNUMBER($H$${first}:$H$${end}))+($H$${first}:$H$${end}<0)+NOT(ISNUMBER($I$${first}:$I$${end}))+($I$${first}:$I$${end}<0)+NOT(ISNUMBER($J$${first}:$J$${end}))+($J$${first}:$J$${end}<=0))>0))>0`;
};

const unitMixMissingRentExpression = (inputs: PropertyInputs) => {
  const end = unitMixEndRow(inputs);
  const first = UNIT_MIX_FIRST_ROW;
  return `SUMPRODUCT(--((($F$${first}:$F$${end}<>"")+($G$${first}:$G$${end}<>"")+($H$${first}:$H$${end}<>"")+($I$${first}:$I$${end}<>"")+($J$${first}:$J$${end}<>""))>0),--((NOT(ISNUMBER($J$${first}:$J$${end}))+($J$${first}:$J$${end}<=0))>0))>0`;
};

const unitMixRentFormula = (inputs: PropertyInputs) => {
  const end = unitMixEndRow(inputs);
  return formula(`=IF(${unitMixIncompleteExpression(inputs)},"",SUMPRODUCT($G$${UNIT_MIX_FIRST_ROW}:$G$${end},$J$${UNIT_MIX_FIRST_ROW}:$J$${end}))`, MONEY);
};

const unitMixStatusFormula = (inputs: PropertyInputs) => formula(
  `=IF(NOT(${unitMixHasEntriesExpression(inputs)}),"ENTER UNIT TYPES",IF(${unitMixMissingRentExpression(inputs)},"ENTER MONTHLY RENT",IF(${unitMixIncompleteExpression(inputs)},"FIX UNIT TYPES","READY")))`,
  undefined,
  'string'
);

const writeOutputRow = (
  ws: WorkSheet,
  utils: XlsxUtils,
  row: number,
  label: string,
  value: ReportValue,
  numberFormat?: string
) => {
  setMerged(ws, utils, row, 6, row, 8, label, styles.label);
  setMerged(ws, utils, row, 9, row, 10, value, styles.output, numberFormat);
};

const writeRental = (
  ws: WorkSheet,
  utils: XlsxUtils,
  start: number,
  inputs: PropertyInputs
) => {
  section(ws, utils, start, 1, 10, 'Rental Analysis');
  const inputRows: Array<[string, ReportValue, string?]> = [
    ['Gross rent / month', unitMixRentFormula(inputs), MONEY],
    ['Down payment', inputs.downPayment, MONEY],
    ['Interest rate', inputs.interestRate, PERCENT],
    ['Loan term', 30, '0 "years"'],
    ['Closing costs', inputs.closingRate, PERCENT],
    ['Additional cash', inputs.additionalCash, MONEY],
    ['Vacancy', inputs.vacancyRate, PERCENT],
    ['Management', inputs.managementRate, PERCENT],
    ['Maintenance', inputs.maintenanceRate, PERCENT],
    ['CapEx reserve', inputs.capExRate, PERCENT],
    ['PMI rate', inputs.pmiRate, PERCENT]
  ];
  inputRows.forEach(([label, value, format], index) =>
    writeInputRow(ws, utils, start + 1 + index, label, value, format,
      index === 0 ? styles.linked : styles.input));
  const c = (offset: number) => `C${start + offset}`;
  const i = (offset: number) => `I${start + offset}`;
  const required = `OR(${FACTS.price}<=0,${FACTS.tax}="",${c(1)}<=0)`;
  writeOutputRow(ws, utils, start + 1, 'Cash required', formula(`=IF(${required},"",${c(2)}+${FACTS.price}*${c(5)}+${c(6)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 2, 'Loan amount', formula(`=IF(${required},"",MAX(${FACTS.price}-${c(2)},0))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 3, 'Monthly P&I', formula(`=IF(${i(2)}="","",IF(${i(2)}=0,0,IF(${c(3)}=0,${i(2)}/${c(4)}/12,-PMT(${c(3)}/12,${c(4)}*12,${i(2)}))))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 4, 'Effective income / month', formula(`=IF(${required},"",${c(1)}*(1-${c(7)}))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 5, 'NOI / month', formula(`=IF(${i(4)}="","",${i(4)}-${FACTS.tax}/12-${FACTS.price}*${FACTS.insurance}/12-${FACTS.hoa}-${c(1)}*${c(9)}-${c(1)}*${c(10)}-${i(4)}*${c(8)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 6, 'Cash flow / month', formula(`=IF(${i(5)}="","",${i(5)}-${i(3)}-IF(${c(2)}<${FACTS.price}*20%,${i(2)}*${c(11)}/12,0))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 7, 'Cap rate', formula(`=IFERROR(${i(5)}*12/${FACTS.price},"")`, PERCENT), PERCENT);
  writeOutputRow(ws, utils, start + 8, 'Cash-on-cash', formula(`=IFERROR(${i(6)}*12/${i(1)},"")`, PERCENT), PERCENT);
  writeOutputRow(ws, utils, start + 9, 'DSCR', formula(`=IF(N(${i(3)})>0,${i(5)}/${i(3)},"")`, MULTIPLE), MULTIPLE);
  setMerged(ws, utils, start + RENTAL_INPUT_ROWS + 1, 1, start + RENTAL_INPUT_ROWS + 1, 10,
    'NOI includes the CapEx reserve. Cash flow also includes financing and PMI below 20% down.', styles.note);
};

const writeFlip = (
  ws: WorkSheet,
  utils: XlsxUtils,
  start: number,
  inputs: PropertyInputs
) => {
  section(ws, utils, start, 1, 10, 'Flip Analysis');
  const inputRows: Array<[string, ReportValue, string?]> = [
    ['ARV', inputs.arv, MONEY],
    ['Rehab budget', inputs.rehab, MONEY],
    ['Down payment', inputs.downPayment, MONEY],
    ['Interest rate', inputs.interestRate, PERCENT],
    ['Holding period', inputs.holdMonths, '0 "months"'],
    ['Closing costs', inputs.closingRate, PERCENT],
    ['Additional cash', inputs.additionalCash, MONEY],
    ['Selling costs', inputs.sellingRate, PERCENT],
    ['MAO rule', inputs.maoRate, PERCENT]
  ];
  inputRows.forEach(([label, value, format], index) =>
    writeInputRow(ws, utils, start + 1 + index, label, value, format));
  const c = (offset: number) => `C${start + offset}`;
  const i = (offset: number) => `I${start + offset}`;
  const required = `OR(${FACTS.price}<=0,${FACTS.tax}="",${c(1)}<=0,${c(2)}="")`;
  writeOutputRow(ws, utils, start + 1, 'Acquisition loan', formula(`=IF(${required},"",MAX(${FACTS.price}-${c(3)},0))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 2, 'Monthly interest', formula(`=IF(${i(1)}="","",${i(1)}*${c(4)}/12)`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 3, 'Monthly holding cost', formula(`=IF(${i(2)}="","",${i(2)}+${FACTS.tax}/12+${FACTS.price}*${FACTS.insurance}/12+${FACTS.hoa})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 4, 'Acquisition costs', formula(`=IF(${required},"",${FACTS.price}*${c(6)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 5, 'Holding costs', formula(`=IF(${i(3)}="","",${i(3)}*${c(5)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 6, 'Selling costs', formula(`=IF(${c(1)}<=0,"",${c(1)}*${c(8)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 7, 'Total project cost', formula(`=IF(${required},"",${FACTS.price}+${c(2)}+${i(4)}+${i(5)}+${i(6)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 8, 'Cash required', formula(`=IF(${required},"",${c(3)}+${c(2)}+${i(4)}+${i(5)}+${c(7)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 9, 'Net profit', formula(`=IF(${i(7)}="","",${c(1)}-${i(7)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 10, 'ROI', formula(`=IFERROR(${i(9)}/${i(8)},"")`, PERCENT), PERCENT);
  writeOutputRow(ws, utils, start + 11, 'Annualized ROI', formula(`=IF(${i(10)}="","",${i(10)}*12/${c(5)})`, PERCENT), PERCENT);
  writeOutputRow(ws, utils, start + 12, 'Maximum allowable offer', formula(`=IF(${required},"",${c(1)}*${c(9)}-${c(2)})`, MONEY), MONEY);
};

const writeBrrrr = (
  ws: WorkSheet,
  utils: XlsxUtils,
  start: number,
  inputs: PropertyInputs
) => {
  section(ws, utils, start, 1, 10, 'BRRRR Analysis');
  const inputRows: Array<[string, ReportValue, string?]> = [
    ['Stabilized rent / month', unitMixRentFormula(inputs), MONEY],
    ['ARV / stabilized value', inputs.arv, MONEY],
    ['Rehab budget', inputs.rehab, MONEY],
    ['Acquisition down payment', inputs.downPayment, MONEY],
    ['Acquisition interest', inputs.interestRate, PERCENT],
    ['Holding period', inputs.holdMonths, '0 "months"'],
    ['Seasoning period', inputs.seasoningMonths, '0 "months"'],
    ['Closing costs', inputs.closingRate, PERCENT],
    ['Additional cash', inputs.additionalCash, MONEY],
    ['Refinance LTV', inputs.refiLtv, PERCENT],
    ['Refinance rate', inputs.refiRate, PERCENT],
    ['Refinance term', 30, '0 "years"'],
    ['Refinance costs', inputs.refiCostRate, PERCENT],
    ['Vacancy', inputs.vacancyRate, PERCENT],
    ['Management', inputs.managementRate, PERCENT],
    ['Maintenance', inputs.maintenanceRate, PERCENT],
    ['CapEx reserve', inputs.capExRate, PERCENT]
  ];
  inputRows.forEach(([label, value, format], index) =>
    writeInputRow(ws, utils, start + 1 + index, label, value, format,
      index === 0 ? styles.linked : styles.input));
  const c = (offset: number) => `C${start + offset}`;
  const i = (offset: number) => `I${start + offset}`;
  const required = `OR(${FACTS.price}<=0,${FACTS.tax}="",${c(1)}<=0,${c(2)}<=0,${c(3)}="")`;
  writeOutputRow(ws, utils, start + 1, 'Original loan', formula(`=IF(${required},"",MAX(${FACTS.price}-${c(4)},0))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 2, 'Monthly acquisition interest', formula(`=IF(${i(1)}="","",${i(1)}*${c(5)}/12)`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 3, 'Monthly holding cost', formula(`=IF(${i(2)}="","",${i(2)}+${FACTS.tax}/12+${FACTS.price}*${FACTS.insurance}/12+${FACTS.hoa})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 4, 'Holding costs', formula(`=IF(${i(3)}="","",${i(3)}*(${c(6)}+${c(7)}))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 5, 'Phase A cash invested', formula(`=IF(${required},"",${c(4)}+${c(3)}+${FACTS.price}*${c(8)}+${i(4)}+${c(9)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 6, 'Refinance loan', formula(`=IF(${c(2)}<=0,"",${c(2)}*${c(10)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 7, 'Original loan payoff', formula(`=IF(${i(1)}="","",${i(1)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 8, 'Refinance costs', formula(`=IF(${i(6)}="","",${i(6)}*${c(13)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 9, 'Cash returned', formula(`=IF(${i(6)}="","",${i(6)}-${i(7)}-${i(8)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 10, 'Cash left in deal', formula(`=IF(${i(5)}="","",${i(5)}-${i(9)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 11, 'Post-refi P&I', formula(`=IF(${i(6)}="","",IF(${c(11)}=0,${i(6)}/${c(12)}/12,-PMT(${c(11)}/12,${c(12)}*12,${i(6)})))`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 12, 'Post-refi NOI / month', formula(`=IF(${required},"",${c(1)}*(1-${c(14)})-IF($C$10="Paid history",${FACTS.tax}/12,${c(2)}*$C$11/12)-${c(2)}*${FACTS.insurance}/12-${FACTS.hoa}-${c(1)}*${c(16)}-${c(1)}*${c(17)}-${c(1)}*(1-${c(14)})*${c(15)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 13, 'Post-refi cash flow / month', formula(`=IF(${i(12)}="","",${i(12)}-${i(11)})`, MONEY), MONEY);
  writeOutputRow(ws, utils, start + 14, 'Return on cash left', formula(`=IF(OR(${i(10)}="",${i(10)}<=0),"",${i(13)}*12/${i(10)})`, PERCENT), PERCENT);
  writeOutputRow(ws, utils, start + 15, 'Refinance DSCR', formula(`=IF(N(${i(11)})>0,${i(12)}/${i(11)},"")`, MULTIPLE), MULTIPLE);
  writeOutputRow(ws, utils, start + 16, 'Equity captured', formula(`=IF(${required},"",${c(2)}-(${FACTS.price}+${c(3)}))`, MONEY), MONEY);
};

const writePropertySheet = (
  utils: XlsxUtils,
  report: PropertyReport
): WorkSheet => {
  const { house, inputs, layout } = report;
  const ws: ReportSheet = utils.aoa_to_sheet([[]]);
  const selected = strategyLabel(inputs.selectedMode);
  const selectedReady = requiredReady(inputs.selectedMode, inputs);
  setMerged(ws, utils, 1, 1, 1, 10, house.address || 'Property Analysis', styles.title);

  put(ws, utils, 2, 1, 'Property key', styles.label);
  setMerged(ws, utils, 2, 2, 2, 3, `${house.source ?? 'listing'}:${house.propertyID}`, styles.ready);
  put(ws, utils, 2, 4, 'Current strategy', styles.label);
  setMerged(ws, utils, 2, 5, 2, 7, selected, styles.body);
  put(ws, utils, 2, 8, 'Readiness', styles.label);
  setMerged(ws, utils, 2, 9, 2, 10,
    formula(`=IF(E2="Rental",B${layout.rentalComparison},IF(E2="Flip",B${layout.flipComparison},B${layout.brrrrComparison}))`, undefined, 'string'),
    selectedReady ? styles.ready : styles.missing);

  const rentRow = inputs.selectedMode === 'brrrr' ? layout.brrrrStart + 1 : layout.rentalStart + 1;
  const arvRow = inputs.selectedMode === 'flip' ? layout.flipStart + 1 : layout.brrrrStart + 2;
  const cards: Array<[number, string, ReportValue, string | undefined, boolean, boolean]> = [
    [1, 'Purchase price', formula('=$C$9', MONEY), MONEY, true, inputs.price > 0],
    [3, 'Units', formula('=$C$17', COUNT), COUNT, true, inputs.units > 0],
    [5, 'Gross rent / month', inputs.selectedMode === 'flip' ? '—'
      : formula(`=IF($C$${rentRow}<=0,"—",$C$${rentRow})`, MONEY), MONEY, inputs.selectedMode !== 'flip', inputs.grossRent > 0],
    [7, 'ARV / stabilized value', inputs.selectedMode === 'rental' ? '—'
      : formula(`=IF($C$${arvRow}="","—",$C$${arvRow})`, MONEY), MONEY, inputs.selectedMode !== 'rental', inputs.arv !== null],
    [9, 'Readiness', formula('=$I$2', undefined, 'string'), undefined, true, selectedReady]
  ];
  for (const [column, label, value, format, required, present] of cards) {
    setMerged(ws, utils, 4, column, 4, column + 1, label, styles.cardLabel);
    setMerged(ws, utils, 5, column, 6, column + 1, value,
      label === 'Readiness' ? present ? styles.ready : styles.missing
        : required && !present ? styles.missing : styles.cardValue, format);
  }

  section(ws, utils, 8, 1, 5, 'Property Facts');
  section(ws, utils, 8, 6, 10, 'Unit Types · edit blue cells; use blank rows to add');
  writeInputRow(ws, utils, 9, 'Purchase price', inputs.price, MONEY);
  writeInputRow(ws, utils, 10, 'Tax basis', inputs.taxBasis);
  writeInputRow(ws, utils, 11, inputs.taxRateLabel, inputs.taxRate, PERCENT);
  writeInputRow(ws, utils, 12, 'Est. post-sale tax / year', inputs.estimatedAnnualTax, MONEY, styles.linked);
  writeInputRow(ws, utils, 13,
    inputs.paidTaxYear ? `Paid tax (${inputs.paidTaxYear}) / year` : 'Paid tax / year',
    inputs.paidAnnualTax, MONEY, styles.linked);
  writeInputRow(ws, utils, 14, 'Property tax used / year', formula(
    '=IF(C10="Paid history",IF(C13="","",C13),IF(OR(C10="Underwriting estimate",C10="Manual rate"),IF(C11="","",C9*C11),""))',
    MONEY), MONEY, styles.output);
  writeInputRow(ws, utils, 15, 'Insurance rate', inputs.insuranceRate, PERCENT);
  writeInputRow(ws, utils, 16, 'HOA / month', inputs.hoa, MONEY);
  const unitEnd = unitMixEndRow(inputs);
  writeInputRow(ws, utils, 17, 'Units', formula(
    `=SUM($G$${UNIT_MIX_FIRST_ROW}:$G$${unitEnd})`, COUNT), COUNT, styles.output);

  ['Unit Type', 'Count', 'Beds', 'Baths', 'Rent / Unit'].forEach((label, index) =>
    put(ws, utils, 9, 6 + index, label, styles.header));
  inputs.unitRows.forEach((unit, index) => {
    const row = UNIT_MIX_FIRST_ROW + index;
    [unit.label, unit.quantity, unit.beds, unit.baths, unit.monthlyRent].forEach((value, columnIndex) =>
      put(ws, utils, row, 6 + columnIndex, value, styles.input,
        columnIndex === 1 ? COUNT : columnIndex === 2 || columnIndex === 3 ? '0.0'
          : columnIndex === 4 ? MONEY : undefined));
  });
  styleRange(ws, utils, UNIT_MIX_FIRST_ROW, 6, unitEnd, 6, styles.input);
  styleRange(ws, utils, UNIT_MIX_FIRST_ROW, 7, unitEnd, 7, styles.input, COUNT);
  styleRange(ws, utils, UNIT_MIX_FIRST_ROW, 8, unitEnd, 9, styles.input, '0.0');
  styleRange(ws, utils, UNIT_MIX_FIRST_ROW, 10, unitEnd, 10, styles.input, MONEY);
  const unitStatusRow = unitEnd + 1;
  setMerged(ws, utils, unitStatusRow, 6, unitStatusRow, 8, 'Unit schedule status', styles.cardLabel);
  setMerged(ws, utils, unitStatusRow, 9, unitStatusRow, 10,
    unitMixStatusFormula(inputs), styles.output);
  const unitTotalRow = unitEnd + 2;
  setMerged(ws, utils, unitTotalRow, 6, unitTotalRow, 8, 'Gross rent / month', styles.cardLabel);
  setMerged(ws, utils, unitTotalRow, 9, unitTotalRow, 10,
    unitMixRentFormula(inputs), styles.output, MONEY);

  section(ws, utils, layout.comparisonSection, 1, 10, 'Strategy Comparison');
  const comparisonHeaders = ['Strategy', 'Status', 'Cash Required', '', 'Monthly Cash Flow', '', 'Cash Returned / Profit', ''];
  comparisonHeaders.forEach((label, index) => put(ws, utils, layout.comparisonHeader, 1 + index, label, styles.header));
  merge(ws, layout.comparisonHeader, 3, layout.comparisonHeader, 4);
  merge(ws, layout.comparisonHeader, 5, layout.comparisonHeader, 6);
  merge(ws, layout.comparisonHeader, 7, layout.comparisonHeader, 8);
  setMerged(ws, utils, layout.comparisonHeader, 9, layout.comparisonHeader, 10, 'Return', styles.header);

  const rentalStatus = formula(`=IF(OR(${FACTS.price}<=0,${FACTS.tax}="",$C$${layout.rentalStart + 1}<=0),"MISSING INPUTS","READY")`, undefined, 'string');
  const flipStatus = formula(`=IF(OR(${FACTS.price}<=0,${FACTS.tax}="",$C$${layout.flipStart + 1}<=0,$C$${layout.flipStart + 2}=""),"MISSING INPUTS","READY")`, undefined, 'string');
  const brrrrStatus = formula(`=IF(OR(${FACTS.price}<=0,${FACTS.tax}="",$C$${layout.brrrrStart + 1}<=0,$C$${layout.brrrrStart + 2}<=0,$C$${layout.brrrrStart + 3}=""),"MISSING INPUTS","READY")`, undefined, 'string');
  const comparisonRows: Array<[number, string, FormulaValue, string, string | null, string | null, string]> = [
    [layout.rentalComparison, 'Rental', rentalStatus, `I${layout.rentalStart + 1}`, `I${layout.rentalStart + 6}`, null, `I${layout.rentalStart + 8}`],
    [layout.flipComparison, 'Flip', flipStatus, `I${layout.flipStart + 8}`, null, `I${layout.flipStart + 9}`, `I${layout.flipStart + 10}`],
    [layout.brrrrComparison, 'BRRRR', brrrrStatus, `I${layout.brrrrStart + 5}`, `I${layout.brrrrStart + 13}`, `I${layout.brrrrStart + 9}`, `I${layout.brrrrStart + 14}`]
  ];
  comparisonRows.forEach(([row, strategy, status, cash, monthly, returned, returnCell]) => {
    put(ws, utils, row, 1, strategy, styles.label);
    put(ws, utils, row, 2, status, requiredReady(strategy === 'Rental' ? 'rental' : strategy === 'Flip' ? 'flip' : 'brrrr', inputs) ? styles.ready : styles.missing);
    setMerged(ws, utils, row, 3, row, 4, formula(`=IF($B${row}<>"READY","",IF(${cash}="","",${cash}))`, MONEY), styles.output, MONEY);
    setMerged(ws, utils, row, 5, row, 6, monthly ? formula(`=IF($B${row}<>"READY","",IF(${monthly}="","",${monthly}))`, MONEY) : '—', styles.output, MONEY);
    setMerged(ws, utils, row, 7, row, 8, returned ? formula(`=IF($B${row}<>"READY","",IF(${returned}="","",${returned}))`, MONEY) : '—', styles.output, MONEY);
    setMerged(ws, utils, row, 9, row, 10, formula(`=IF($B${row}<>"READY","",IF(${returnCell}="","",${returnCell}))`, PERCENT), styles.output, PERCENT);
  });

  writeRental(ws, utils, layout.rentalStart, inputs);
  writeFlip(ws, utils, layout.flipStart, inputs);
  writeBrrrr(ws, utils, layout.brrrrStart, inputs);

  ws['!missingInputs'] = [
    FACTS_PRICE_ROW, 14, 15, 17, // price, tax used, insurance, units; HOA may legitimately be 0
    layout.rentalStart + 1, layout.rentalStart + 4,
    layout.flipStart + 1, layout.flipStart + 2, layout.flipStart + 5,
    layout.brrrrStart + 1, layout.brrrrStart + 2, layout.brrrrStart + 3,
    layout.brrrrStart + 6, layout.brrrrStart + 10, layout.brrrrStart + 12
  ];
  ws['!allowZeroInputs'] = [
    14,
    layout.flipStart + 2,
    layout.brrrrStart + 3
  ];
  ws['!unitMix'] = { startRow: UNIT_MIX_FIRST_ROW, endRow: unitEnd };
  if (inputs.taxBaselineNote) ws['!taxBaselineNote'] = inputs.taxBaselineNote;

  section(ws, utils, layout.compsStart, 1, 5, 'Rent Comps');
  section(ws, utils, layout.compsStart, 6, 10, 'Sale Comps');
  ['Comparable', 'Amount', 'Unit scope', 'Source', 'Listing'].forEach((label, index) =>
    put(ws, utils, layout.compsStart + 1, 1 + index, label, styles.header));
  ['Comparable', 'Amount', 'Beds / Baths', 'Source', 'Listing'].forEach((label, index) =>
    put(ws, utils, layout.compsStart + 1, 6 + index, label, styles.header));
  const rentComps = (house.comps ?? []).filter((comp) => comp.kind === 'rent');
  const saleComps = (house.comps ?? []).filter((comp) => comp.kind === 'sold');
  const compRows = Math.max(3, rentComps.length, saleComps.length);
  for (let index = 0; index < compRows; index += 1) {
    const row = layout.compsStart + 2 + index;
    const rent = rentComps[index];
    const sale = saleComps[index];
    if (rent) {
      const group = rent.unitGroupId
        ? house.localParams?.unitRent?.groups.find((candidate) => candidate.id === rent.unitGroupId)
        : null;
      put(ws, utils, row, 1, safeLink(rent.address, rent.url, `Open on ${rent.source}`), styles.link);
      put(ws, utils, row, 2, rent.amount, styles.body, MONEY);
      put(ws, utils, row, 3, group ? rentUnitGroupLabel(group) : 'Property-level', styles.body);
      put(ws, utils, row, 4, rent.source, styles.body);
      put(ws, utils, row, 5, safeLink('Open ↗', rent.url, `Open on ${rent.source}`), styles.link);
    }
    if (sale) {
      put(ws, utils, row, 6, safeLink(sale.address, sale.url, `Open on ${sale.source}`), styles.link);
      put(ws, utils, row, 7, sale.amount, styles.body, MONEY);
      put(ws, utils, row, 8, `${sale.beds || '—'} / ${sale.baths || '—'}`, styles.body);
      put(ws, utils, row, 9, sale.source, styles.body);
      put(ws, utils, row, 10, safeLink('Open ↗', sale.url, `Open on ${sale.source}`), styles.link);
    }
  }
  styleRange(ws, utils, layout.compsStart + 2, 1, layout.compsStart + 1 + compRows, 10, styles.body);

  section(ws, utils, layout.checksStart, 1, 10, 'Checks');
  const checks = [
    ['Rental inputs', formula(`=B${layout.rentalComparison}`, undefined, 'string')],
    ['Flip inputs', formula(`=B${layout.flipComparison}`, undefined, 'string')],
    ['BRRRR inputs', formula(`=B${layout.brrrrComparison}`, undefined, 'string')],
    ['Unit schedule', unitMixStatusFormula(inputs)]
  ] as const;
  checks.forEach(([label, result], index) => {
    const row = layout.checksStart + 1 + index;
    setMerged(ws, utils, row, 1, row, 8, label, styles.label);
    setMerged(ws, utils, row, 9, row, 10, result,
      label === 'Unit schedule' ? inputs.grossRent > 0 ? styles.ready : styles.missing
        : requiredReady(index === 0 ? 'rental' : index === 1 ? 'flip' : 'brrrr', inputs) ? styles.ready : styles.missing);
  });

  ws['!cols'] = [22, 17, 13, 13, 16, 22, 14, 14, 16, 22].map((wch) => ({ wch }));
  ws['!rows'] = Array.from({ length: layout.lastRow }, () => ({ hpt: 18 }));
  ws['!rows'][0] = { hpt: 28 };
  ws['!ref'] = `A1:J${layout.lastRow}`;
  return ws;
};

const writePortfolio = (utils: XlsxUtils, reports: PropertyReport[]): WorkSheet => {
  const ws = utils.aoa_to_sheet([[]]);
  setMerged(ws, utils, 1, 1, 1, 9, 'Investor Sidecar · Analysis Report', styles.title);
  setMerged(ws, utils, 2, 1, 2, 9, 'Blue = editable input · Black = formula', styles.note);
  const headers = ['Property', 'Current Strategy', 'Status', 'Price', 'Units', 'Primary Metric', 'Result', 'Property Sheet', 'Listing'];
  headers.forEach((header, index) => put(ws, utils, 4, index + 1, header, styles.header));
  reports.forEach((report, index) => {
    const row = 5 + index;
    const { inputs, layout, sheetName, house } = report;
    const selected = strategyLabel(inputs.selectedMode);
    const metric = inputs.selectedMode === 'rental' ? 'Monthly cash flow'
      : inputs.selectedMode === 'flip' ? 'Net profit' : 'Cash left in deal';
    const resultAddress = inputs.selectedMode === 'rental' ? `I${layout.rentalStart + 6}`
      : inputs.selectedMode === 'flip' ? `I${layout.flipStart + 9}` : `I${layout.brrrrStart + 10}`;
    const sheetRef = `'${sheetName.replace(/'/g, "''")}'`;
    put(ws, utils, row, 1, { text: house.address || sheetName, target: `#${sheetRef}!A1`, tooltip: `Open ${sheetName}` }, styles.link);
    put(ws, utils, row, 2, selected, styles.label);
    put(ws, utils, row, 3, formula(`=${sheetRef}!I2`, undefined, 'string'), requiredReady(inputs.selectedMode, inputs) ? styles.ready : styles.missing);
    put(ws, utils, row, 4, formula(`=${sheetRef}!C9`, MONEY), styles.linked, MONEY);
    put(ws, utils, row, 5, formula(`=${sheetRef}!C17`, COUNT), styles.linked, COUNT);
    put(ws, utils, row, 6, metric, styles.body);
    put(ws, utils, row, 7,
      formula(`=IF(${sheetRef}!I2="READY",${sheetRef}!${resultAddress},"")`, MONEY),
      styles.linked, MONEY);
    put(ws, utils, row, 8, { text: sheetName, target: `#${sheetRef}!A1`, tooltip: `Open ${sheetName}` }, styles.link);
    put(ws, utils, row, 9, safeLink(`Open ${house.source ?? 'listing'} ↗`, house.url, 'Open original listing'), styles.link);
  });
  const lastRow = Math.max(5, 4 + reports.length);
  styleRange(ws, utils, 5, 1, lastRow, 9, styles.body);
  ws['!autofilter'] = { ref: `A4:I${lastRow}` };
  ws['!cols'] = [34, 18, 20, 14, 10, 20, 16, 24, 18].map((wch) => ({ wch }));
  ws['!rows'] = Array.from({ length: lastRow + 1 }, () => ({ hpt: 18 }));
  ws['!rows'][0] = { hpt: 28 };
  ws['!ref'] = `A1:I${lastRow}`;
  return ws;
};

const compLinks = (comp: Comp) => {
  const links = [{ source: comp.source, url: comp.url }, ...(comp.listingLinks ?? [])];
  const unique = new Map<string, { source: string; url: string }>();
  links.forEach((link) => {
    if (link.url && !unique.has(link.url)) unique.set(link.url, { source: link.source, url: link.url });
  });
  return [...unique.values()];
};

const writeComps = (utils: XlsxUtils, reports: PropertyReport[]): WorkSheet => {
  const ws = utils.aoa_to_sheet([[]]);
  setMerged(ws, utils, 1, 1, 1, 13, 'Investor Sidecar · Comparables', styles.title);
  const headers = [
    'Subject', 'Type', 'Unit Layout', 'Comparable', 'Amount', 'Basis', 'Beds', 'Baths',
    'Sq Ft', 'Sources', 'Redfin', 'Zillow', 'Homes.com'
  ];
  headers.forEach((header, index) => put(ws, utils, 3, index + 1, header, styles.header));
  let row = 4;
  for (const report of reports) {
    for (const comp of report.house.comps ?? []) {
      const group = comp.kind === 'rent' && comp.unitGroupId
        ? report.house.localParams?.unitRent?.groups.find((candidate) => candidate.id === comp.unitGroupId)
        : null;
      const links = compLinks(comp);
      const primary = links[0];
      const bySource = new Map(links.map((link) => [link.source, link.url]));
      put(ws, utils, row, 1, report.house.address || report.sheetName, styles.body);
      put(ws, utils, row, 2, comp.kind === 'rent' ? 'Rent' : 'Sale', styles.body);
      put(ws, utils, row, 3, group ? rentUnitGroupLabel(group) : 'Property-level', styles.body);
      put(ws, utils, row, 4, safeLink(comp.address, primary?.url, `Open on ${primary?.source ?? comp.source}`), styles.link);
      put(ws, utils, row, 5, comp.amount, styles.body, MONEY);
      put(ws, utils, row, 6, comp.amountLabel, styles.body);
      put(ws, utils, row, 7, numberFromText(comp.beds), styles.body, '0.0');
      put(ws, utils, row, 8, numberFromText(comp.baths), styles.body, '0.0');
      put(ws, utils, row, 9, numberFromText(comp.sqft), styles.body, COUNT);
      put(ws, utils, row, 10, links.map((link) => link.source).join(' · ') || comp.source, styles.body);
      put(ws, utils, row, 11, bySource.get('redfin') ? safeLink('Open ↗', bySource.get('redfin'), 'Open on Redfin') : null, styles.link);
      put(ws, utils, row, 12, bySource.get('zillow') ? safeLink('Open ↗', bySource.get('zillow'), 'Open on Zillow') : null, styles.link);
      put(ws, utils, row, 13, bySource.get('homes') ? safeLink('Open ↗', bySource.get('homes'), 'Open on Homes.com') : null, styles.link);
      row += 1;
    }
  }
  const lastRow = Math.max(4, row - 1);
  styleRange(ws, utils, 4, 1, lastRow, 13, styles.body);
  ws['!autofilter'] = { ref: `A3:M${lastRow}` };
  ws['!cols'] = [28, 10, 20, 28, 14, 14, 10, 10, 12, 18, 12, 12, 12].map((wch) => ({ wch }));
  ws['!rows'] = Array.from({ length: lastRow + 1 }, () => ({ hpt: 18 }));
  ws['!rows'][0] = { hpt: 28 };
  ws['!ref'] = `A1:M${lastRow}`;
  return ws;
};

export function buildAnalysisReportXlsx(
  utils: XlsxUtils,
  houses: House[],
  globals: GlobalParameters,
  taxBaselines: PropertyTaxBaselines = new Map()
): WorkBook {
  const workbook = utils.book_new();
  const usedNames = new Set<string>(['portfolio', 'comps']);
  const reports: PropertyReport[] = houses.map((house) => {
    const inputs = inputsFor(house, globals, taxBaselines);
    return {
      house,
      sheetName: makeSheetName(house, usedNames),
      inputs,
      layout: layoutFor(inputs, house)
    };
  });

  utils.book_append_sheet(workbook, writePortfolio(utils, reports), 'Portfolio');
  reports.forEach((report) =>
    utils.book_append_sheet(workbook, writePropertySheet(utils, report), report.sheetName));
  utils.book_append_sheet(workbook, writeComps(utils, reports), 'Comps');
  workbook.Workbook = { ...(workbook.Workbook ?? {}) };
  (workbook.Workbook as unknown as Record<string, unknown>).CalcPr = {
    calcMode: 'auto', fullCalcOnLoad: '1', forceFullCalc: '1'
  };
  workbook.Props = {
    ...(workbook.Props ?? {}),
    Title: 'Investor Sidecar Analysis Report',
    Subject: 'Property analysis',
    Author: 'Investor Sidecar'
  };
  return workbook;
}

type ModelStyle = {
  fill?: { patternType?: string; fgColor?: { rgb?: string } };
  font?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    color?: { rgb?: string };
    sz?: number;
  };
  alignment?: {
    horizontal?: string;
    vertical?: string;
    wrapText?: boolean;
  };
  border?: Record<string, { style?: string; color?: { rgb?: string } }>;
  protection?: { locked?: boolean };
};

const argb = (rgb: string | undefined) => rgb ? `FF${rgb.replace(/^#/, '').slice(-6)}` : undefined;

const excelJsStyle = (model: ModelStyle | undefined): Partial<ExcelJS.Style> => {
  if (!model) return {};
  const style: Partial<ExcelJS.Style> = {};
  if (model.font) {
    style.font = {
      name: 'Arial',
      size: model.font.sz ?? 11,
      bold: model.font.bold,
      italic: model.font.italic,
      underline: model.font.underline,
      color: model.font.color?.rgb ? { argb: argb(model.font.color.rgb)! } : undefined
    };
  }
  if (model.fill?.fgColor?.rgb) {
    style.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: argb(model.fill.fgColor.rgb)! }
    };
  }
  if (model.alignment) {
    style.alignment = {
      horizontal: model.alignment.horizontal === 'center' ? 'center'
        : model.alignment.horizontal === 'right' ? 'right' : 'left',
      vertical: 'middle',
      wrapText: model.alignment.wrapText
    };
  }
  if (model.protection) style.protection = model.protection;
  if (model.border) {
    const edge = (name: string): Partial<ExcelJS.Border> | undefined => {
      const source = model.border?.[name];
      if (!source?.style) return undefined;
      return {
        style: source.style as ExcelJS.BorderStyle,
        color: source.color?.rgb ? { argb: argb(source.color.rgb)! } : undefined
      };
    };
    style.border = {
      top: edge('top'),
      bottom: edge('bottom'),
      left: edge('left'),
      right: edge('right')
    };
  }
  return style;
};

const modelRange = (utils: XlsxUtils, mergeRange: NonNullable<WorkSheet['!merges']>[number]) =>
  `${utils.encode_cell(mergeRange.s)}:${utils.encode_cell(mergeRange.e)}`;

const addMissingInputFormatting = (
  worksheet: ExcelJS.Worksheet,
  rows: number[],
  allowZeroRows: number[] = []
) => {
  const allowZero = new Set(allowZeroRows);
  rows.forEach((row, index) => {
    worksheet.addConditionalFormatting({
      ref: `C${row}:D${row}`,
      rules: [{
        type: 'expression',
        priority: index + 1,
        formulae: [allowZero.has(row)
          ? `$C$${row}=""`
          : `OR($C$${row}="",$C$${row}<=0)`],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: `FF${COLORS.redFill}` },
            bgColor: { argb: `FF${COLORS.redFill}` }
          },
          font: { bold: true, color: { argb: `FF${COLORS.red}` } }
        }
      }]
    });
  });
};

const addUnitMixControls = (
  worksheet: ExcelJS.Worksheet,
  unitMix: NonNullable<ReportSheet['!unitMix']>
) => {
  const { startRow, endRow } = unitMix;
  for (let row = startRow; row <= endRow; row += 1) {
    worksheet.getCell(`G${row}`).dataValidation = {
      type: 'whole', operator: 'greaterThan', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorTitle: 'Enter a unit count',
      error: 'Count must be a whole number greater than zero.'
    };
    worksheet.getCell(`H${row}`).dataValidation = {
      type: 'whole', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorTitle: 'Enter bedrooms',
      error: 'Bedrooms must be a whole number of zero or more.'
    };
    worksheet.getCell(`I${row}`).dataValidation = {
      type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorTitle: 'Enter bathrooms',
      error: 'Bathrooms must be zero or more.'
    };
    worksheet.getCell(`J${row}`).dataValidation = {
      type: 'decimal', operator: 'greaterThan', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorTitle: 'Enter monthly rent',
      error: 'Monthly rent must be greater than zero.'
    };
  }

  worksheet.addConditionalFormatting({
    ref: `F${startRow}:J${endRow}`,
    rules: [{
      type: 'expression',
      priority: 1,
      formulae: [
        `AND(COUNTA($F${startRow}:$J${startRow})>0,OR($F${startRow}="",NOT(ISNUMBER($G${startRow})),$G${startRow}<=0,NOT(ISNUMBER($H${startRow})),$H${startRow}<0,NOT(ISNUMBER($I${startRow})),$I${startRow}<0,NOT(ISNUMBER($J${startRow})),$J${startRow}<=0))`
      ],
      style: {
        fill: {
          type: 'pattern', pattern: 'solid',
          fgColor: { argb: `FF${COLORS.redFill}` },
          bgColor: { argb: `FF${COLORS.redFill}` }
        },
        font: { bold: true, color: { argb: `FF${COLORS.red}` } }
      }
    }]
  });

  const statusRow = endRow + 1;
  worksheet.addConditionalFormatting({
    ref: `I${statusRow}:J${statusRow}`,
    rules: [{
      type: 'expression', priority: 2, formulae: [`$I${statusRow}<>"READY"`],
      style: {
        fill: {
          type: 'pattern', pattern: 'solid',
          fgColor: { argb: `FF${COLORS.redFill}` },
          bgColor: { argb: `FF${COLORS.redFill}` }
        },
        font: { bold: true, color: { argb: `FF${COLORS.red}` } }
      }
    }, {
      type: 'expression', priority: 3, formulae: [`$I${statusRow}="READY"`],
      style: {
        fill: {
          type: 'pattern', pattern: 'solid',
          fgColor: { argb: `FF${COLORS.greenFill}` },
          bgColor: { argb: `FF${COLORS.greenFill}` }
        },
        font: { bold: true, color: { argb: `FF${COLORS.green}` } }
      }
    }]
  });
};

export function buildAnalysisReportExcelJs(
  excelJs: typeof import('exceljs'),
  utils: XlsxUtils,
  model: WorkBook
): ExcelJS.Workbook {
  const workbook = new excelJs.Workbook();
  workbook.creator = 'Investor Sidecar';
  workbook.title = 'Investor Sidecar Analysis Report';
  workbook.subject = 'Property analysis';
  workbook.calcProperties.fullCalcOnLoad = true;
  (workbook.calcProperties as unknown as Record<string, unknown>).forceFullCalc = true;
  (workbook.calcProperties as unknown as Record<string, unknown>).calcMode = 'auto';

  model.SheetNames.forEach((sheetName) => {
    const source = model.Sheets[sheetName] as ReportSheet;
    const frozenRows = sheetName === 'Portfolio' ? 4 : sheetName === 'Comps' ? 3 : 2;
    const worksheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: frozenRows, showGridLines: false }],
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
      }
    });

    Object.entries(source).forEach(([address, sourceCell]) => {
      if (address.startsWith('!') || !sourceCell || Array.isArray(sourceCell)) return;
      const cell = sourceCell as CellObject;
      const target = worksheet.getCell(address);
      if (cell.f) {
        target.value = { formula: cell.f, result: cell.v ?? 0 };
      } else if (cell.l?.Target) {
        target.value = {
          text: String(cell.v ?? ''),
          hyperlink: cell.l.Target,
          tooltip: cell.l.Tooltip
        };
      } else if (cell.t !== 'z') {
        target.value = cell.v ?? null;
      }
      if (cell.z) target.numFmt = String(cell.z);
      target.style = { ...target.style, ...excelJsStyle(cell.s as ModelStyle | undefined) };
    });

    for (const merged of source['!merges'] ?? []) worksheet.mergeCells(modelRange(utils, merged));
    (source['!cols'] ?? []).forEach((column, index) => {
      if (column?.wch) worksheet.getColumn(index + 1).width = column.wch;
    });
    (source['!rows'] ?? []).forEach((row, index) => {
      if (row?.hpt) worksheet.getRow(index + 1).height = row.hpt;
    });
    const autoFilter = source['!autofilter'];
    if (autoFilter?.ref) worksheet.autoFilter = autoFilter.ref;
    if (sheetName !== 'Portfolio' && sheetName !== 'Comps') {
      worksheet.getCell('C10').dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ['"Underwriting estimate,Manual rate,Paid history"']
      };
      if (source['!taxBaselineNote']) worksheet.getCell('C11').note = source['!taxBaselineNote'];
    }
    if (source['!missingInputs']?.length) {
      addMissingInputFormatting(worksheet, source['!missingInputs'], source['!allowZeroInputs']);
    }
    if (source['!unitMix']) addUnitMixControls(worksheet, source['!unitMix']);
    // Lock everything except blue input cells; no password, so users can unprotect from the Review tab.
    (worksheet as unknown as Record<string, unknown>).sheetProtection = {
      sheet: true,
      selectLockedCells: true,
      selectUnlockedCells: true,
      sort: true,
      autoFilter: true,
      formatColumns: true,
      formatRows: true
    };
  });
  return workbook;
}
