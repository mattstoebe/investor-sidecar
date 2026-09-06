import { describe, expect, it } from 'vitest';
import { buildWorkbook } from '../src/export';
import type { FormulaCell, HyperlinkCell } from '../src/export';
import { DEFAULT_GLOBAL_PARAMETERS } from '../src/App';
import type { Comp, GlobalParameters, House } from '../src/App';
import type { PropertyTaxBaseline } from '../src/property-tax-baselines';

const globals: GlobalParameters = { ...DEFAULT_GLOBAL_PARAMETERS, propertyTaxRate: 1.2 };

const comp = (kind: Comp['kind'], id: string, amount: number): Comp => ({
  source: 'redfin', propertyID: id, kind,
  listingStatus: kind === 'rent' ? undefined : 'sold',
  address: `${id} Comp St`, amount,
  amountLabel: kind === 'rent' ? 'rent' : 'sold',
  beds: '3', baths: '2', sqft: '1,600',
  url: `https://www.redfin.com/home/${id}`,
  capturedAt: Date.UTC(2026, 6, 1)
});

const house = (id: string, overrides: Partial<House> = {}): House => ({
  source: 'redfin',
  address: `${id} Test St, Dallas, TX 75210`,
  price: '$400,000', beds: '3', baths: '2', sqft: '1,800',
  propertyID: id, url: `https://www.redfin.com/home/${id}`,
  latitude: 32.7, longitude: -96.8,
  localParams: { sliderValue: 2800 },
  ...overrides
});

const at = (headers: string[], row: unknown[], header: string) => row[headers.indexOf(header)];
const columnName = (index: number) => {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    value -= 1;
    result = String.fromCharCode(65 + value % 26) + result;
    value = Math.floor(value / 26);
  }
  return result;
};
const cellRef = (headers: string[], header: string, row = 2) =>
  `${columnName(headers.indexOf(header))}${row}`;
const asFormula = (value: unknown): FormulaCell => {
  expect(value).toMatchObject({ formula: expect.stringMatching(/^=/) });
  return value as FormulaCell;
};
const asHyperlink = (value: unknown): HyperlinkCell => {
  expect(value).toMatchObject({
    text: expect.any(String),
    hyperlink: expect.stringMatching(/^https:\/\//)
  });
  return value as HyperlinkCell;
};

describe('two-sheet Excel model', () => {
  it('exports exactly one row per house and one row per comparable', () => {
    const workbook = buildWorkbook([
      house('a', { comps: [comp('sold', 's1', 425000), comp('rent', 'r1', 2900)] }),
      house('b')
    ], globals);

    expect([workbook.houses.name, workbook.comps.name]).toEqual(['Houses', 'House Comps']);
    expect(workbook.houses.rows).toHaveLength(2);
    expect(workbook.comps.rows).toHaveLength(2);
    expect(workbook.houses.rows.every((row) => row.length === workbook.houses.headers.length)).toBe(true);
    expect(workbook.comps.rows.every((row) => row.length === workbook.comps.headers.length)).toBe(true);
  });

  it('exports paid history and post-sale estimates as separate tax facts', () => {
    const workbook = buildWorkbook([house('a', {
      details: {
        enrichedAt: Date.UTC(2026, 7, 3), propertyType: 'Single Family', yearBuilt: 1925,
        tax: {
          year: 2025, annualAmount: 6200, assessedValue: 355000,
          estimatedMonthlyAmount: 900,
          annualSourceLabel: 'Redfin tax history',
          estimatedSourceLabel: 'Redfin payment estimate',
          history: [{ year: 2025, annualAmount: 6200, assessedValue: 355000 }]
        },
        extraFacts: [{ label: 'Heating', value: 'Forced air' }]
      }
    })], globals);
    const row = workbook.houses.rows[0];

    expect(at(workbook.houses.headers, row, 'Property Type')).toBe('Single Family');
    expect(at(workbook.houses.headers, row, 'Paid Annual Tax')).toBe(6200);
    expect(at(workbook.houses.headers, row, 'Estimated Post-sale Monthly Tax')).toBe(900);
    expect(at(workbook.houses.headers, row, 'Paid Tax Source')).toBe('Redfin tax history');
    expect(at(workbook.houses.headers, row, 'Estimated Tax Source')).toBe('Redfin payment estimate');
    expect(String(at(workbook.houses.headers, row, 'Other Listing Facts'))).toContain('Heating: Forced air');
  });

  it('seeds analysis and comp summaries with formulas instead of frozen results', () => {
    const workbook = buildWorkbook([house('a', {
      details: { tax: { annualAmount: 6000, year: 2025 } },
      comps: [comp('sold', 's1', 425000), comp('rent', 'r1', 2900)]
    })], globals);
    const row = workbook.houses.rows[0];

    const taxFormula = asFormula(at(workbook.houses.headers, row, 'Effective Annual Tax')).formula;
    expect(taxFormula).not.toContain(cellRef(workbook.houses.headers, 'Estimated Post-sale Annual Tax'));
    expect(taxFormula).not.toContain(cellRef(workbook.houses.headers, 'Estimated Post-sale Monthly Tax'));
    expect(taxFormula).toContain(`${cellRef(workbook.houses.headers, 'Tax Basis')}="Paid history"`);
    expect(at(workbook.houses.headers, workbook.houses.rows[0], 'Tax Basis')).toBe('Manual rate');
    expect(asFormula(at(workbook.houses.headers, row, 'Monthly P&I')).formula).toContain('PMT(');
    expect(asFormula(at(workbook.houses.headers, row, 'Average Sale Comp')).formula).toContain('AVERAGEIFS');
    expect(asFormula(at(workbook.houses.headers, row, 'Cap Rate %')).numberFormat).toBe('0.00%');
  });

  it('exports a dollar down payment as an alternative input rather than a cash cap', () => {
    const workbook = buildWorkbook([house('a', {
      localParams: {
        sliderValue: 2800,
        downPaymentMode: 'dollars',
        downPaymentDollars: 50000
      }
    })], globals);
    const row = workbook.houses.rows[0];

    expect(at(workbook.houses.headers, row, 'Down Payment Mode')).toBe('Dollars');
    expect(at(workbook.houses.headers, row, 'Down Payment Input')).toBe(50000);
    expect(asFormula(at(workbook.houses.headers, row, 'Down Payment')).formula).toContain('="Dollars"');
    expect(workbook.houses.headers).not.toContain('Max Down');
  });

  it('labels rent and sale comps and links each row back to its subject through formulas', () => {
    const workbook = buildWorkbook([house('a', {
      comps: [comp('sold', 's1', 425000), comp('rent', 'r1', 2900)]
    })], globals);
    const [sale, rent] = workbook.comps.rows;

    expect(at(workbook.comps.headers, sale, 'Comp Type')).toBe('Sale');
    expect(at(workbook.comps.headers, rent, 'Comp Type')).toBe('Rent');
    expect(asFormula(at(workbook.comps.headers, sale, 'Subject Address')).resultType).toBe('string');
    expect(asFormula(at(workbook.comps.headers, sale, 'Subject Price')).formula).toContain("'Houses'!");
    expect(asFormula(at(workbook.comps.headers, rent, 'Amount Delta %')).numberFormat).toBe('0.0%');
  });

  it('embeds clickable listing links in each comparable address and link cell', () => {
    const workbook = buildWorkbook([house('a', {
      comps: [comp('rent', 'r1', 2900)]
    })], globals);
    const row = workbook.comps.rows[0];
    const address = asHyperlink(at(workbook.comps.headers, row, 'Comp Address'));
    const listing = asHyperlink(at(workbook.comps.headers, row, 'Comp URL'));

    expect(address.text).toBe('r1 Comp St');
    expect(address.hyperlink).toBe('https://www.redfin.com/home/r1');
    expect(listing.text).toBe('Open listing ↗');
    expect(listing.hyperlink).toBe(address.hyperlink);
  });

  it('exports grouped gross rent and compares a scoped comp to its unit layout', () => {
    const groups = [
      { id: 'two-one', label: 'Second floor', quantity: 2, beds: 2, baths: 1, monthlyRent: 1600 }
    ];
    const rentComp = { ...comp('rent', 'r1', 1700), unitGroupId: 'two-one', beds: '2', baths: '1' };
    const workbook = buildWorkbook([house('a', {
      beds: '4', baths: '2',
      localParams: { sliderValue: 999, unitRent: { enabled: true, groups } },
      comps: [rentComp]
    })], globals);
    const houseRow = workbook.houses.rows[0];
    const compRow = workbook.comps.rows[0];

    expect(at(workbook.houses.headers, houseRow, 'Monthly Rent')).toBe(3200);
    expect(at(workbook.comps.headers, compRow, 'Unit Layout')).toBe('Second floor');
    expect(at(workbook.comps.headers, compRow, 'Unit Quantity')).toBe(2);
    expect(at(workbook.comps.headers, compRow, 'Subject Rent')).toBe(1600);
    expect(asFormula(at(workbook.comps.headers, compRow, 'Beds Delta')).formula).toMatch(/-2/);
    expect(asFormula(at(workbook.comps.headers, compRow, 'Baths Delta')).formula).toMatch(/-1/);
  });

  it('lets an explicit per-house tax rate override page tax in the formula precedence', () => {
    const workbook = buildWorkbook([house('a', {
      localParams: { sliderValue: 2800, propertyTaxRate: 2 },
      details: { tax: { annualAmount: 6000 } }
    })], globals);
    const formulaCell = asFormula(at(
      workbook.houses.headers,
      workbook.houses.rows[0],
      'Effective Annual Tax'
    ));

    expect(formulaCell.formula).toContain('/100');
    expect(at(workbook.houses.headers, workbook.houses.rows[0], 'Tax Rate Override %')).toBe(2);
  });

  it('never uses paid tax history as the projected expense fallback', () => {
    const workbook = buildWorkbook([house('a', {
      details: { tax: { annualAmount: 1200, year: 2025 } }
    })], globals);
    const formulaCell = asFormula(at(
      workbook.houses.headers,
      workbook.houses.rows[0],
      'Effective Annual Tax'
    ));

    expect(formulaCell.formula).toContain(`${cellRef(workbook.houses.headers, 'Tax Basis')}="Paid history"`);
    expect(at(workbook.houses.headers, workbook.houses.rows[0], 'Tax Basis')).toBe('Manual rate');
    expect(formulaCell.formula).toContain(cellRef(workbook.houses.headers, 'Global Tax Rate %'));
  });

  it('defaults the spreadsheet to an editable underwriting baseline when available', () => {
    const baselines = new Map<string, PropertyTaxBaseline>([['75210', {
      zip: '75210', effectiveRate: 0.00956432,
      aggregateTax: 1243800, aggregateHomeValue: 130045800,
      relativeMarginOfError: 0.580928, confidence: 'low', vintage: 2024
    }]]);
    const workbook = buildWorkbook([house('a')], globals, baselines);
    const row = workbook.houses.rows[0];

    expect(at(workbook.houses.headers, row, 'ZIP Code')).toBe('75210');
    expect(at(workbook.houses.headers, row, 'Underwriting Tax Baseline %')).toBeCloseTo(0.956432);
    expect(at(workbook.houses.headers, row, 'Underwriting Tax Geography')).toBe('ZIP 75210');
    expect(at(workbook.houses.headers, row, 'Tax Basis')).toBe('Underwriting estimate');
    const formulaCell = asFormula(at(workbook.houses.headers, row, 'Effective Annual Tax'));
    expect(formulaCell.formula).toContain(`${cellRef(workbook.houses.headers, 'Tax Basis')}="Underwriting estimate"`);
    expect(formulaCell.formula).toContain(cellRef(workbook.houses.headers, 'Underwriting Tax Baseline %'));
  });
});
