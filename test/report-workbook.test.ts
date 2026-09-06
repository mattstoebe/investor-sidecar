import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as ExcelJS from 'exceljs';
import { read as xlsxRead, utils as XLSXUtils } from 'xlsx';
import { buildAnalysisReportExcelJs, buildAnalysisReportXlsx } from '../src/report-workbook';
import { DEFAULT_GLOBAL_PARAMETERS } from '../src/settings';
import type { PropertyTaxBaseline } from '../src/property-tax-baselines';
import type { Comp, House } from '../src/types';

const comparable = (kind: Comp['kind'], id: string, amount: number, source: Comp['source'] = 'redfin'): Comp => ({
  source,
  propertyID: id,
  kind,
  listingStatus: kind === 'rent' ? undefined : 'sold',
  address: `${id} Comp St`,
  amount,
  amountLabel: kind === 'rent' ? 'rent' : 'sold',
  beds: kind === 'rent' ? '2' : '5',
  baths: kind === 'rent' ? '1' : '2',
  sqft: kind === 'rent' ? '950' : '2,850',
  url: `https://www.${source === 'homes' ? 'homes.com' : `${source}.com`}/listing/${id}`,
  capturedAt: Date.UTC(2026, 7, 1)
});

const rental: House = {
  source: 'redfin',
  address: '1 Test St, Chicago, IL 60647',
  price: '$425,000',
  beds: '3',
  baths: '2',
  sqft: '1,680',
  propertyID: 'rental-1',
  url: 'https://www.redfin.com/home/rental-1',
  latitude: 41.9,
  longitude: -87.7,
  hoa: 0,
  details: { tax: { annualAmount: 6800, estimatedMonthlyAmount: 750, year: 2025 } },
  localParams: { mode: 'rental', sliderValue: 3150, percentDown: 10, arv: 510000, rehabBudget: 45000 },
  comps: [comparable('rent', 'rent-1', 3250), comparable('sold', 'sale-1', 439000, 'zillow')]
};

const multifamily: House = {
  source: 'homes',
  address: '1842 W Addison St, Chicago, IL',
  price: '$875,000',
  beds: '5',
  baths: '2',
  sqft: '3,100',
  propertyID: 'multi-1',
  url: 'https://www.homes.com/property/multi-1',
  latitude: 41.95,
  longitude: -87.67,
  details: { tax: { annualAmount: 12000, year: 2025 } },
  localParams: {
    mode: 'brrrr',
    sliderValue: 6400,
    arv: 1100000,
    rehabBudget: 140000,
    unitRent: {
      enabled: true,
      groups: [
        { id: 'unit-1', label: 'Unit 1', quantity: 1, beds: 2, baths: 1, monthlyRent: 3100 },
        { id: 'unit-2', label: 'Unit 2', quantity: 1, beds: 3, baths: 1, monthlyRent: 3350 }
      ]
    }
  },
  comps: [
    {
      ...comparable('rent', 'multi-rent', 3200),
      unitGroupId: 'unit-1',
      listingLinks: [{
        source: 'zillow',
        propertyID: 'multi-rent-zillow',
        url: 'https://www.zillow.com/homedetails/multi-rent-zillow'
      }]
    },
    comparable('sold', 'multi-sale', 910000, 'homes')
  ]
};

const missingFlip: House = {
  source: 'zillow',
  address: '9 Missing Ave, Chicago, IL',
  price: '$280,000',
  beds: '4',
  baths: '2',
  sqft: '2,050',
  propertyID: 'flip-1',
  url: 'https://www.zillow.com/homedetails/flip-1',
  latitude: 41.8,
  longitude: -87.6,
  localParams: { mode: 'flip', sliderValue: 0 }
};

const taxBaselines = new Map<string, PropertyTaxBaseline>([['60647', {
  zip: '60647', effectiveRate: 0.01423857,
  aggregateTax: 150571900, aggregateHomeValue: 10574928700,
  relativeMarginOfError: 0.084485, confidence: 'high', vintage: 2024
}]]);

const findCell = (sheet: import('xlsx').WorkSheet, value: string) => {
  const range = XLSXUtils.decode_range(sheet['!ref'] ?? 'A1:A1');
  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      const address = XLSXUtils.encode_cell({ r: row, c: column });
      if (sheet[address]?.v === value) return { address, row, column };
    }
  }
  throw new Error(`Could not find ${value}`);
};

const sectionCell = (
  sheet: import('xlsx').WorkSheet,
  sectionLabel: string,
  rowOffset: number,
  column: number
) => {
  const section = findCell(sheet, sectionLabel);
  const address = XLSXUtils.encode_cell({ r: section.row + rowOffset, c: column });
  return { address, cell: sheet[address] };
};

describe('screen-oriented analysis report workbook', () => {
  it('builds a portfolio, one formula-driven sheet per property, and clickable comps', async () => {
    const workbook = buildAnalysisReportXlsx(
      XLSXUtils,
      [rental, multifamily, missingFlip],
      { ...DEFAULT_GLOBAL_PARAMETERS, vacancyRate: 5, maintenanceRate: 5, capExRate: 5 },
      taxBaselines
    );

    expect(workbook.SheetNames).toEqual([
      'Portfolio', '1 Test St', '1842 W Addison St', '9 Missing Ave', 'Comps'
    ]);
    const rentalSheet = workbook.Sheets['1 Test St'];
    expect(rentalSheet.C9.v).toBe(425000);
    expect(rentalSheet.C10.v).toBe('Underwriting estimate');
    expect(rentalSheet.C11.v).toBeCloseTo(0.01423857);
    expect(rentalSheet.A11.v).toBe('Underwriting estimate (ZIP 60647)');
    expect(rentalSheet.C12.v).toBe(9000); // post-sale estimate stays visible as evidence
    expect(rentalSheet.C13.v).toBe(6800); // paid tax stays visible as evidence
    expect(rentalSheet.C14.f).toContain('C10="Paid history"');
    expect(rentalSheet.C14.f).toContain('C10="Underwriting estimate"');
    expect(findCell(rentalSheet, 'Strategy Comparison')).toBeTruthy();
    expect(findCell(rentalSheet, 'Rental Analysis')).toBeTruthy();
    expect(findCell(rentalSheet, 'Flip Analysis')).toBeTruthy();
    expect(findCell(rentalSheet, 'BRRRR Analysis')).toBeTruthy();

    // Rent is seeded into an editable unit schedule and every rental strategy links to its roll-up.
    const rentalRent = sectionCell(rentalSheet, 'Rental Analysis', 1, 2);
    const flipArv = sectionCell(rentalSheet, 'Flip Analysis', 1, 2);
    const flipRehab = sectionCell(rentalSheet, 'Flip Analysis', 2, 2);
    const brrrrRent = sectionCell(rentalSheet, 'BRRRR Analysis', 1, 2);
    const brrrrArv = sectionCell(rentalSheet, 'BRRRR Analysis', 2, 2);
    const brrrrRehab = sectionCell(rentalSheet, 'BRRRR Analysis', 3, 2);
    expect(rentalSheet.F10.v).toBe('Whole property');
    expect(rentalSheet.G10.v).toBe(1);
    expect(rentalSheet.J10.v).toBe(3150);
    expect(rentalSheet.C17.f).toBe('SUM($G$10:$G$21)');
    expect(rentalRent.cell.f).toContain('SUMPRODUCT($G$10:$G$21,$J$10:$J$21)');
    expect(rentalRent.cell.f).toContain('NOT(ISNUMBER($J$10:$J$21))');
    expect(flipArv.cell.v).toBe(510000);
    expect(flipRehab.cell.v).toBe(45000);
    expect(brrrrRent.cell.f).toBe(rentalRent.cell.f);
    expect(brrrrArv.cell.v).toBe(510000);
    expect(brrrrRehab.cell.v).toBe(45000);

    const cashFlowLabel = findCell(rentalSheet, 'Cash flow / month');
    const cashFlow = rentalSheet[XLSXUtils.encode_cell({ r: cashFlowLabel.row, c: 8 })];
    const rentalCapEx = sectionCell(rentalSheet, 'Rental Analysis', 10, 2);
    const rentalPmi = sectionCell(rentalSheet, 'Rental Analysis', 11, 2);
    const rentalNoi = sectionCell(rentalSheet, 'Rental Analysis', 5, 8);
    expect(rentalPmi.cell.v).toBe(DEFAULT_GLOBAL_PARAMETERS.pmiRate / 100);
    expect(rentalNoi.cell.f).toContain(rentalCapEx.address);
    expect(cashFlow.f).toContain(rentalNoi.address);
    expect(cashFlow.f).toContain(rentalPmi.address);
    expect(cashFlow.f).toContain('*20%');
    const paymentLabel = findCell(rentalSheet, 'Monthly P&I');
    const payment = rentalSheet[XLSXUtils.encode_cell({ r: paymentLabel.row, c: 8 })];
    expect(payment.f).toContain('PMT');
    // Rental cash required uses the rental block's own closing costs and additional cash.
    const rentalCashRequired = sectionCell(rentalSheet, 'Rental Analysis', 1, 8).cell;
    expect(rentalCashRequired.f).toContain(`$C$14="",${rentalRent.address}<=0`);
    // Flip outputs never reference rental or BRRRR cells.
    const flipSection = findCell(rentalSheet, 'Flip Analysis');
    const flipOutputFormulas = Array.from({ length: 12 }, (_, index) =>
      rentalSheet[XLSXUtils.encode_cell({ r: flipSection.row + 1 + index, c: 8 })]?.f ?? '');
    expect(flipOutputFormulas.every((value) => !value.includes(rentalRent.address))).toBe(true);
    expect(flipOutputFormulas.every((value) => !value.includes(brrrrRent.address))).toBe(true);

    const brrrrHolding = sectionCell(rentalSheet, 'BRRRR Analysis', 4, 8).cell;
    const brrrrPayoff = sectionCell(rentalSheet, 'BRRRR Analysis', 7, 8).cell;
    const brrrrOriginalLoan = sectionCell(rentalSheet, 'BRRRR Analysis', 1, 8);
    const brrrrNoi = sectionCell(rentalSheet, 'BRRRR Analysis', 12, 8).cell;
    const brrrrCashFlow = sectionCell(rentalSheet, 'BRRRR Analysis', 13, 8).cell;
    const brrrrCapEx = sectionCell(rentalSheet, 'BRRRR Analysis', 17, 2);
    expect(brrrrHolding.f).toContain('+'); // holding period plus seasoning period
    expect(brrrrPayoff.f).toContain(brrrrOriginalLoan.address);
    expect(brrrrPayoff.f).not.toContain('FV(');
    expect(brrrrNoi.f).toContain('$C$10="Paid history"');
    expect(brrrrNoi.f).toContain(`${brrrrArv.address}*$C$11/12`);
    expect(brrrrNoi.f).toContain(brrrrCapEx.address);
    expect(brrrrCashFlow.f).not.toContain(brrrrCapEx.address);

    const multifamilySheet = workbook.Sheets['1842 W Addison St'];
    expect(multifamilySheet.F10.v).toBe('Unit 1');
    expect(multifamilySheet.F11.v).toBe('Unit 2');
    expect(multifamilySheet.J10.v).toBe(3100);
    const multifamilyRentalRent = sectionCell(multifamilySheet, 'Rental Analysis', 1, 2).cell;
    const multifamilyBrrrrRent = sectionCell(multifamilySheet, 'BRRRR Analysis', 1, 2).cell;
    expect(multifamilyRentalRent.f).toContain('SUMPRODUCT($G$10:$G$21,$J$10:$J$21)');
    expect(multifamilyBrrrrRent.f).toBe(multifamilyRentalRent.f);
    expect(multifamilySheet.I22.f).toContain('ENTER MONTHLY RENT');
    expect(multifamilySheet.I22.f).toContain('FIX UNIT TYPES');
    const multifamilyRentalStatus = sectionCell(multifamilySheet, 'Strategy Comparison', 2, 1).cell;
    expect(multifamilyRentalStatus.f).toContain('$C$14=""');
    expect(workbook.Sheets.Portfolio.G6.f).toContain('I2="READY"');

    const comps = workbook.Sheets.Comps;
    const comparableAddress = comps.D4;
    expect(comparableAddress.v).toBe('rent-1 Comp St');
    expect(comparableAddress.l?.Target).toBe('https://www.redfin.com/listing/rent-1');
    expect(comps.K4.v).toBe('Open ↗');
    expect(comps.K4.l?.Target).toBe(comparableAddress.l?.Target);
    expect(comps.K6.l?.Target).toBe('https://www.redfin.com/listing/multi-rent');
    expect(comps.L6.l?.Target).toBe('https://www.zillow.com/homedetails/multi-rent-zillow');

    const excelWorkbook = buildAnalysisReportExcelJs(ExcelJS, XLSXUtils, workbook);
    const buffer = await excelWorkbook.xlsx.writeBuffer();
    const reread = xlsxRead(buffer, { type: 'array', cellFormula: true, cellStyles: true });
    expect(reread.Sheets.Comps.D4.l?.Target).toBe('https://www.redfin.com/listing/rent-1');
    expect(reread.Sheets['1 Test St'][paymentLabel.address.replace(/^F/, 'I')].f).toContain('PMT');

    const styledRoundTrip = new ExcelJS.Workbook();
    await styledRoundTrip.xlsx.load(buffer);
    const styledProperty = styledRoundTrip.getWorksheet('1 Test St')!;
    const styledMultifamily = styledRoundTrip.getWorksheet('1842 W Addison St')!;
    expect(styledProperty.getCell('A1').fill).toMatchObject({
      type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF172554' }
    });
    expect(styledProperty.getCell('C9').font.color).toMatchObject({ argb: 'FF0000FF' });
    expect(styledProperty.getCell('C10').dataValidation).toMatchObject({
      type: 'list',
      formulae: ['"Underwriting estimate,Manual rate,Paid history"']
    });
    expect(styledProperty.getCell('C11').note).toBeTruthy();
    expect(styledRoundTrip.getWorksheet('Comps')!.getCell('D4').value).toMatchObject({
      text: 'rent-1 Comp St', hyperlink: 'https://www.redfin.com/listing/rent-1'
    });

    const missingProperty = styledRoundTrip.getWorksheet('9 Missing Ave')!;
    expect(missingProperty.getCell(flipArv.address).fill).toMatchObject({
      type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' }
    });
    const missingRules = (missingProperty as unknown as {
      conditionalFormattings: Array<{ ref: string; rules: Array<{ formulae?: string[] }> }>;
    }).conditionalFormattings;
    const missingInputRules = missingRules.filter((rule) => rule.ref.startsWith('C'));
    expect(missingInputRules).toHaveLength(15);
    const flipArvRow = flipArv.address.replace(/^C/, '');
    expect(missingInputRules[6].rules[0].formulae).toEqual([
      `OR($C$${flipArvRow}="",$C$${flipArvRow}<=0)`
    ]);
    expect(missingRules.map((rule) => rule.ref)).toContain('F10:J21');
    expect(missingRules.map((rule) => rule.ref)).toContain('I22:J22');

    // Input cells are unlocked, formulas stay locked, and the sheet is protected without a password.
    expect(styledProperty.getCell('C9').protection).toMatchObject({ locked: false });
    expect(styledProperty.getCell(rentalRent.address).protection?.locked).not.toBe(false);
    expect(styledProperty.getCell('I21').protection).toMatchObject({ locked: false });
    ['F10', 'G10', 'H10', 'I10', 'J10', 'F21', 'G21', 'H21', 'I21', 'J21'].forEach((address) =>
      expect(styledMultifamily.getCell(address).protection).toMatchObject({ locked: false }));
    expect(styledMultifamily.getCell('J10').fill).toMatchObject({
      type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' }
    });
    expect(styledMultifamily.getCell('G10').dataValidation).toMatchObject({
      type: 'whole', operator: 'greaterThan', allowBlank: true, formulae: [0]
    });
    expect(styledMultifamily.getCell('J21').dataValidation).toMatchObject({
      type: 'decimal', operator: 'greaterThan', allowBlank: true, formulae: [0]
    });
    expect(styledMultifamily.getCell(brrrrRent.address).protection?.locked).not.toBe(false);
    const propertyProtection = (styledProperty as unknown as {
      sheetProtection: { sheet?: boolean; hashValue?: string };
    }).sheetProtection;
    expect(propertyProtection.sheet).toBe(true);
    expect(propertyProtection.hashValue).toBeUndefined();

    const fixturePath = process.env.REPORT_FIXTURE_PATH;
    if (fixturePath) writeFileSync(fixturePath, new Uint8Array(buffer));
  });

  it('keeps explicit zero rehab and zero property tax as valid calculator inputs', () => {
    const zeroRehab: House = {
      ...rental,
      propertyID: 'zero-rehab',
      address: '2 Cosmetic Ave, Austin, TX 78701',
      localParams: { mode: 'flip', arv: 500000, rehabBudget: 0, sliderValue: 2500 }
    };
    const workbook = buildAnalysisReportXlsx(
      XLSXUtils,
      [zeroRehab],
      { ...DEFAULT_GLOBAL_PARAMETERS, propertyTaxRate: 0 }
    );
    const sheet = workbook.Sheets['2 Cosmetic Ave'];
    const rehab = sectionCell(sheet, 'Flip Analysis', 2, 2);
    const flipStatus = sectionCell(sheet, 'Strategy Comparison', 3, 1).cell;
    const absoluteRehab = `$C$${rehab.address.slice(1)}`;
    expect(rehab.cell.v).toBe(0);
    expect(flipStatus.f).toContain(`${absoluteRehab}=""`);
    expect(flipStatus.f).not.toContain(`${absoluteRehab}<=0`);
    expect(flipStatus.f).toContain('$C$14=""');
  });
});
