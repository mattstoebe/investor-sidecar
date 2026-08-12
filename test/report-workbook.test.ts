import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as ExcelJS from 'exceljs';
import { read as xlsxRead, utils as XLSXUtils } from 'xlsx';
import { buildAnalysisReportExcelJs, buildAnalysisReportXlsx } from '../src/report-workbook';
import { DEFAULT_GLOBAL_PARAMETERS } from '../src/settings';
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
  address: '1 Test St, Chicago, IL',
  price: '$425,000',
  beds: '3',
  baths: '2',
  sqft: '1,680',
  propertyID: 'rental-1',
  url: 'https://www.redfin.com/home/rental-1',
  latitude: 41.9,
  longitude: -87.7,
  hoa: 0,
  details: { tax: { annualAmount: 6800, year: 2025 } },
  localParams: { mode: 'rental', sliderValue: 3150, arv: 510000, rehabBudget: 45000 },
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

describe('screen-oriented analysis report workbook', () => {
  it('builds a portfolio, one formula-driven sheet per property, and clickable comps', async () => {
    const workbook = buildAnalysisReportXlsx(
      XLSXUtils,
      [rental, multifamily, missingFlip],
      { ...DEFAULT_GLOBAL_PARAMETERS, vacancyRate: 5, maintenanceRate: 5, capExRate: 5 }
    );

    expect(workbook.SheetNames).toEqual([
      'Portfolio', '1 Test St', '1842 W Addison St', '9 Missing Ave', 'Comps'
    ]);
    const rentalSheet = workbook.Sheets['1 Test St'];
    expect(rentalSheet.C9.v).toBe(425000);
    expect(findCell(rentalSheet, 'Strategy Comparison')).toBeTruthy();
    expect(findCell(rentalSheet, 'Rental Analysis')).toBeTruthy();
    expect(findCell(rentalSheet, 'Flip Analysis')).toBeTruthy();
    expect(findCell(rentalSheet, 'BRRRR Analysis')).toBeTruthy();

    // Per-strategy inputs, seeded from the same extension values.
    expect(rentalSheet.C25.v).toBe(3150); // rental gross rent
    expect(rentalSheet.C38.v).toBe(510000); // flip ARV
    expect(rentalSheet.C39.v).toBe(45000); // flip rehab
    expect(rentalSheet.C52.v).toBe(3150); // BRRRR stabilized rent
    expect(rentalSheet.C53.v).toBe(510000); // BRRRR ARV
    expect(rentalSheet.C54.v).toBe(45000); // BRRRR rehab

    const cashFlowLabel = findCell(rentalSheet, 'Cash flow / month');
    const cashFlow = rentalSheet[XLSXUtils.encode_cell({ r: cashFlowLabel.row, c: 8 })];
    expect(cashFlow.f).toContain('C25');
    const paymentLabel = findCell(rentalSheet, 'Monthly P&I');
    const payment = rentalSheet[XLSXUtils.encode_cell({ r: paymentLabel.row, c: 8 })];
    expect(payment.f).toContain('PMT');
    // Rental cash required uses the rental block's own closing costs and additional cash.
    expect(rentalSheet.I25.f).toBe('IF(OR($C$9<=0,C25<=0),"",C26+$C$9*C29+C30)');
    // Flip outputs never reference rental or BRRRR cells.
    expect(rentalSheet.I45.f).toContain('C38');
    expect(rentalSheet.I45.f).not.toContain('C52');

    const multifamilySheet = workbook.Sheets['1842 W Addison St'];
    expect(multifamilySheet.F10.v).toBe('Unit 1');
    expect(multifamilySheet.F11.v).toBe('Unit 2');
    expect(multifamilySheet.J10.v).toBe(3100);
    expect(multifamilySheet.C52.v).toBe(6450); // BRRRR rent from unit mix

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
    expect(styledProperty.getCell('A1').fill).toMatchObject({
      type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF172554' }
    });
    expect(styledProperty.getCell('C9').font.color).toMatchObject({ argb: 'FF0000FF' });
    expect(styledRoundTrip.getWorksheet('Comps')!.getCell('D4').value).toMatchObject({
      text: 'rent-1 Comp St', hyperlink: 'https://www.redfin.com/listing/rent-1'
    });

    const missingProperty = styledRoundTrip.getWorksheet('9 Missing Ave')!;
    expect(missingProperty.getCell('C38').fill).toMatchObject({
      type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' }
    });
    const missingRules = (missingProperty as unknown as {
      conditionalFormattings: Array<{ ref: string; rules: Array<{ formulae?: string[] }> }>;
    }).conditionalFormattings;
    expect(missingRules.map((rule) => rule.ref)).toEqual([
      'C9:D9', 'C10:D10', 'C11:D11', 'C13:D13',
      'C25:D25', 'C28:D28',
      'C38:D38', 'C39:D39', 'C42:D42',
      'C52:D52', 'C53:D53', 'C54:D54', 'C57:D57', 'C61:D61', 'C63:D63'
    ]);
    expect(missingRules[6].rules[0].formulae).toEqual(['OR($C$38="",$C$38<=0)']);

    // Input cells are unlocked, formulas stay locked, and the sheet is protected without a password.
    expect(styledProperty.getCell('C9').protection).toMatchObject({ locked: false });
    expect(styledProperty.getCell('C25').protection).toMatchObject({ locked: false });
    expect(styledProperty.getCell('I25').protection?.locked).not.toBe(false);
    const propertyProtection = (styledProperty as unknown as {
      sheetProtection: { sheet?: boolean; hashValue?: string };
    }).sheetProtection;
    expect(propertyProtection.sheet).toBe(true);
    expect(propertyProtection.hashValue).toBeUndefined();

    const fixturePath = process.env.REPORT_FIXTURE_PATH;
    if (fixturePath) writeFileSync(fixturePath, new Uint8Array(buffer));
  });
});
