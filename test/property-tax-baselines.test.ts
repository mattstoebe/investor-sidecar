import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  extractAddressZip,
  parsePropertyTaxCalculatorRates,
  parsePropertyTaxMarketRates,
  parsePropertyTaxBaselines,
  parsePropertyTaxZipCounties,
  parseTaxAddress,
  propertyTaxBaselineFor
} from '../src/property-tax-baselines';

const csv = `zip,effective_rate,aggregate_tax,aggregate_home_value,tax_margin_of_error,home_value_margin_of_error,relative_margin_of_error,confidence,vintage
00601,0.00500000,500,100000,50,5000,0.111803,medium,2024
60647,0.01423857,150571900,10574928700,7294764,731938245,0.084485,high,2024
`;

const marketCsv = `level,state,name,county_fips,effective_rate,property_count,source_as_of_date,source_url
city,IL,Chicago,17031,0.012700,694226,2026-06-10,https://example.com/cook
county,IL,Cook County,17031,0.015500,1501747,2026-06-10,https://example.com/cook
city,MO,St. Louis,29510,0.017000,10000,2026-06-10,https://example.com/st-louis
city,TX,Springfield,48001,0.010000,5000,2026-06-10,https://example.com/one
city,TX,Springfield,48003,0.020000,5000,2026-06-10,https://example.com/two
county,TX,One County,48001,0.011000,5000,2026-06-10,https://example.com/one
county,TX,Two County,48003,0.021000,5000,2026-06-10,https://example.com/two
`;

const crosswalkCsv = `zip,county_fips,county_name,land_share,dominant
60647,17031,Cook County,1.000000,1
70000,48001,One County,0.600000,1
70000,48003,Two County,0.400000,0
`;

const calculatorCsv = `state,county_name,county_fips,effective_rate,retrieved_on,source_url
IL,Cook County,17031,0.018900,2026-08-17,https://example.com/illinois-calculator
`;

const combined = () => {
  const market = parsePropertyTaxMarketRates(marketCsv);
  return {
    zip: parsePropertyTaxBaselines(csv),
    city: market.city,
    county: market.county,
    calculatorCounty: parsePropertyTaxCalculatorRates(calculatorCsv),
    zipCounties: parsePropertyTaxZipCounties(crosswalkCsv)
  };
};

describe('property-tax ZIP baselines', () => {
  it('preserves leading zeros and parses rates as decimal values', () => {
    const baselines = parsePropertyTaxBaselines(csv);
    expect(baselines.get('00601')).toMatchObject({ effectiveRate: 0.005, vintage: 2024 });
    expect(baselines.get('60647')).toMatchObject({ confidence: 'high' });
  });

  it('uses the trailing ZIP rather than a five-digit street number', () => {
    expect(extractAddressZip('12345 Long Rd, Chicago, IL 60647-1234')).toBe('60647');
  });

  it('parses city, state, and ZIP from listing addresses with unit commas', () => {
    expect(parseTaxAddress('918 W Fullerton Ave, APT 2, Chicago, IL 60614')).toEqual({
      city: 'Chicago', state: 'IL', zip: '60614'
    });
    expect(parseTaxAddress('1842 W Addison St, Chicago, IL')).toEqual({
      city: 'Chicago', state: 'IL', zip: null
    });
  });

  it('looks up a baseline from a full listing address', () => {
    expect(propertyTaxBaselineFor('1 Test St, Chicago, IL 60647', parsePropertyTaxBaselines(csv)))
      .toMatchObject({ zip: '60647', effectiveRate: 0.01423857 });
  });

  it('shows city, county, and ZIP evidence and conservatively selects the highest match', () => {
    const resolved = propertyTaxBaselineFor('1 Test St, Chicago, IL 60647', combined());
    expect(resolved?.evidence?.map((item) => item.sourceLabel)).toEqual([
      'AssessorSearch property records', 'AssessorSearch property records',
      'SmartAsset calculator', 'U.S. Census ACS'
    ]);
    expect(resolved).toMatchObject({ effectiveRate: 0.0189 });
    expect(resolved?.selectedEvidence).toMatchObject({
      geography: 'county', geographyLabel: 'Cook County, IL', sourceLabel: 'SmartAsset calculator'
    });
  });

  it('keeps cross-county ZIP ambiguity visible instead of silently choosing a county', () => {
    const resolved = propertyTaxBaselineFor('1 Test St, Springfield, TX 70000', combined());
    expect(resolved?.evidence?.filter((item) => item.geography === 'county')).toHaveLength(2);
    expect(resolved?.effectiveRate).toBe(0.021);
    expect(resolved?.matchNotes?.join(' ')).toContain('crosses 2 counties');
  });

  it('normalizes common city aliases but does not guess between duplicate cities without a ZIP', () => {
    expect(propertyTaxBaselineFor('1 Test St, Saint Louis, MO', combined())?.selectedEvidence)
      .toMatchObject({ geographyLabel: 'St. Louis, MO' });
    expect(propertyTaxBaselineFor('1 Test St, Springfield, TX', combined())).toBeNull();
  });

  it('ships the nationwide Census baseline file with representative ZIPs', () => {
    const bundled = parsePropertyTaxBaselines(readFileSync(
      resolve(__dirname, '../public/data/property-tax-baselines.csv'), 'utf8'
    ));
    expect(bundled.size).toBeGreaterThan(29_000);
    expect(bundled.get('60647')).toMatchObject({ vintage: 2024, confidence: 'high' });
    expect(bundled.get('75210')?.effectiveRate).toBeGreaterThan(0);
  });

  it('ships nationwide market-rate and ZIP/county files with Chicago coverage', () => {
    const market = parsePropertyTaxMarketRates(readFileSync(
      resolve(__dirname, '../public/data/property-tax-market-rates.csv'), 'utf8'
    ));
    const crosswalk = parsePropertyTaxZipCounties(readFileSync(
      resolve(__dirname, '../public/data/property-tax-zip-counties.csv'), 'utf8'
    ));
    const calculator = parsePropertyTaxCalculatorRates(readFileSync(
      resolve(__dirname, '../public/data/property-tax-calculator-rates.csv'), 'utf8'
    ));
    expect(market.city.size).toBeGreaterThan(19_000);
    expect(market.county.size).toBeGreaterThan(3_000);
    expect(market.city.get('IL|chicago')?.[0]).toMatchObject({ countyFips: '17031' });
    expect(crosswalk.get('60647')?.[0]).toMatchObject({ countyFips: '17031', dominant: true });
    expect(calculator.size).toBeGreaterThan(800);
    expect(calculator.get('17031')).toMatchObject({ effectiveRate: 0.0189 });
    const bundledZip = parsePropertyTaxBaselines(readFileSync(
      resolve(__dirname, '../public/data/property-tax-baselines.csv'), 'utf8'
    ));
    const chicago = propertyTaxBaselineFor('1 Test St, Chicago, IL 60647', {
      zip: bundledZip, city: market.city, county: market.county,
      calculatorCounty: calculator, zipCounties: crosswalk
    });
    expect(chicago?.evidence).toHaveLength(4);
    expect(chicago?.selectedEvidence).toMatchObject({
      geographyLabel: 'Cook County, IL', effectiveRate: 0.0189,
      sourceLabel: 'SmartAsset calculator'
    });
  });
});
