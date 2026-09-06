export const PROPERTY_TAX_BASELINE_PATH = 'data/property-tax-baselines.csv';
export const PROPERTY_TAX_MARKET_RATES_PATH = 'data/property-tax-market-rates.csv';
export const PROPERTY_TAX_ZIP_COUNTIES_PATH = 'data/property-tax-zip-counties.csv';
export const PROPERTY_TAX_CALCULATOR_RATES_PATH = 'data/property-tax-calculator-rates.csv';
export const PROPERTY_TAX_BASELINE_SOURCE =
  'https://www.census.gov/programs-surveys/acs/data/summary-file.html';
export const PROPERTY_TAX_MARKET_SOURCE =
  'https://assessorsearch.com/data/property-tax-rates-by-county/';
export const PROPERTY_TAX_CROSSWALK_SOURCE =
  'https://www.census.gov/geographies/reference-files/2020/geo/relationship-files.html';
export const PROPERTY_TAX_CALCULATOR_SOURCE = 'https://smartasset.com/taxes/property-taxes';

export type TaxBaselineConfidence = 'high' | 'medium' | 'low';
export type TaxBaselineGeography = 'city' | 'county' | 'zip';

interface ZipPropertyTaxBaseline {
  zip: string;
  /** Effective paid-tax rate as a decimal; 0.014 means 1.4%. */
  effectiveRate: number;
  aggregateTax: number;
  aggregateHomeValue: number;
  relativeMarginOfError: number | null;
  confidence: TaxBaselineConfidence;
  vintage: number;
}

export interface PropertyTaxEvidence {
  geography: TaxBaselineGeography;
  geographyLabel: string;
  effectiveRate: number;
  sourceLabel: 'AssessorSearch property records' | 'SmartAsset calculator' | 'U.S. Census ACS';
  sourceUrl: string;
  asOfLabel: string;
  confidence: TaxBaselineConfidence;
  propertyCount: number | null;
  matchDetail: string;
}

/** A resolved, auditable underwriting rate for one listing address. */
export interface PropertyTaxBaseline {
  zip: string;
  effectiveRate: number;
  confidence: TaxBaselineConfidence;
  vintage: number;
  selectedEvidence?: PropertyTaxEvidence;
  evidence?: readonly PropertyTaxEvidence[];
  matchNotes?: readonly string[];
  aggregateTax: number | null;
  aggregateHomeValue: number | null;
  relativeMarginOfError: number | null;
}

export interface ParsedTaxAddress {
  city: string | null;
  state: string | null;
  zip: string | null;
}

interface PropertyTaxMarketRate {
  level: 'city' | 'county';
  state: string;
  name: string;
  countyFips: string;
  effectiveRate: number;
  propertyCount: number;
  sourceAsOfDate: string;
  sourceUrl: string;
}

interface ZipCountyMatch {
  zip: string;
  countyFips: string;
  countyName: string;
  landShare: number;
  dominant: boolean;
}

interface PropertyTaxCalculatorRate {
  state: string;
  countyName: string;
  countyFips: string;
  effectiveRate: number;
  retrievedOn: string;
  sourceUrl: string;
}

export interface PropertyTaxBaselineCollection {
  zip: ReadonlyMap<string, ZipPropertyTaxBaseline>;
  city: ReadonlyMap<string, readonly PropertyTaxMarketRate[]>;
  county: ReadonlyMap<string, PropertyTaxMarketRate>;
  calculatorCounty: ReadonlyMap<string, PropertyTaxCalculatorRate>;
  zipCounties: ReadonlyMap<string, readonly ZipCountyMatch[]>;
}

/** The map form remains accepted so older exports/tests and saved builds degrade to ZIP-only. */
export type PropertyTaxBaselines =
  | PropertyTaxBaselineCollection
  | ReadonlyMap<string, ZipPropertyTaxBaseline | PropertyTaxBaseline>;

export const EMPTY_PROPERTY_TAX_BASELINES: PropertyTaxBaselineCollection = {
  zip: new Map(), city: new Map(), county: new Map(), calculatorCounty: new Map(),
  zipCounties: new Map()
};

const isBaselineCollection = (
  value: PropertyTaxBaselines
): value is PropertyTaxBaselineCollection => 'zip' in value && 'zipCounties' in value;

export function extractAddressZip(address: string | null | undefined): string | null {
  const matches = String(address ?? '').match(/\b\d{5}(?:-\d{4})?\b/g);
  return matches?.at(-1)?.slice(0, 5) ?? null;
}

export function parseTaxAddress(address: string | null | undefined): ParsedTaxAddress {
  const text = String(address ?? '').trim();
  const match = text.match(/(?:^|,)\s*([^,]+?)\s*,\s*([A-Za-z]{2})(?:\s+(\d{5})(?:-\d{4})?)?\s*$/);
  return {
    city: match?.[1]?.trim() || null,
    state: match?.[2]?.toUpperCase() || null,
    zip: match?.[3] ?? extractAddressZip(text)
  };
}

const normalizedPlace = (value: string): string => value
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/\bsaint\b/g, 'st')
  .replace(/\bfort\b/g, 'ft')
  .replace(/\bmount\b/g, 'mt')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const cityKey = (state: string, city: string): string => `${state}|${normalizedPlace(city)}`;

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (character === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
    } else field += character;
  }
  if (field || row.length) {
    row.push(field);
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

export function parsePropertyTaxBaselines(csv: string): Map<string, ZipPropertyTaxBaseline> {
  const rows = parseCsvRows(csv.trim());
  const headers = rows.shift() ?? [];
  const index = (name: string) => headers.indexOf(name);
  const fields = {
    zip: index('zip'), rate: index('effective_rate'), tax: index('aggregate_tax'),
    value: index('aggregate_home_value'), relativeMoe: index('relative_margin_of_error'),
    confidence: index('confidence'), vintage: index('vintage')
  };
  if (Object.values(fields).some((field) => field < 0)) {
    throw new Error('Property-tax baseline CSV is missing required columns.');
  }

  const baselines = new Map<string, ZipPropertyTaxBaseline>();
  for (const columns of rows) {
    const zip = columns[fields.zip] ?? '';
    const effectiveRate = Number(columns[fields.rate]);
    const aggregateTax = Number(columns[fields.tax]);
    const aggregateHomeValue = Number(columns[fields.value]);
    const vintage = Number(columns[fields.vintage]);
    const confidence = columns[fields.confidence];
    const rawMoe = columns[fields.relativeMoe];
    const relativeMarginOfError = rawMoe ? Number(rawMoe) : null;
    if (!/^\d{5}$/.test(zip) || !Number.isFinite(effectiveRate) || effectiveRate < 0
      || !Number.isFinite(aggregateTax) || aggregateTax < 0
      || !Number.isFinite(aggregateHomeValue) || aggregateHomeValue <= 0
      || !Number.isInteger(vintage)
      || (confidence !== 'high' && confidence !== 'medium' && confidence !== 'low')
      || (relativeMarginOfError !== null && !Number.isFinite(relativeMarginOfError))) continue;
    baselines.set(zip, {
      zip, effectiveRate, aggregateTax, aggregateHomeValue,
      relativeMarginOfError, confidence, vintage
    });
  }
  return baselines;
}

export function parsePropertyTaxMarketRates(csv: string): {
  city: Map<string, PropertyTaxMarketRate[]>;
  county: Map<string, PropertyTaxMarketRate>;
} {
  const rows = parseCsvRows(csv.trim());
  const headers = rows.shift() ?? [];
  const index = (name: string) => headers.indexOf(name);
  const fields = {
    level: index('level'), state: index('state'), name: index('name'),
    countyFips: index('county_fips'), rate: index('effective_rate'),
    count: index('property_count'), asOf: index('source_as_of_date'), source: index('source_url')
  };
  if (Object.values(fields).some((field) => field < 0)) {
    throw new Error('Property-tax market-rate CSV is missing required columns.');
  }

  const city = new Map<string, PropertyTaxMarketRate[]>();
  const county = new Map<string, PropertyTaxMarketRate>();
  for (const columns of rows) {
    const level = columns[fields.level];
    const state = columns[fields.state]?.toUpperCase() ?? '';
    const name = columns[fields.name]?.trim() ?? '';
    const countyFips = columns[fields.countyFips] ?? '';
    const effectiveRate = Number(columns[fields.rate]);
    const propertyCount = Number(columns[fields.count]);
    if ((level !== 'city' && level !== 'county') || !/^[A-Z]{2}$/.test(state) || !name
      || !/^\d{5}$/.test(countyFips) || !Number.isFinite(effectiveRate) || effectiveRate <= 0
      || !Number.isFinite(propertyCount) || propertyCount <= 0) continue;
    const rate: PropertyTaxMarketRate = {
      level, state, name, countyFips, effectiveRate, propertyCount,
      sourceAsOfDate: columns[fields.asOf] ?? '',
      sourceUrl: columns[fields.source] || PROPERTY_TAX_MARKET_SOURCE
    };
    if (level === 'county') county.set(countyFips, rate);
    else {
      const key = cityKey(state, name);
      const matches = city.get(key) ?? [];
      matches.push(rate);
      city.set(key, matches);
    }
  }
  return { city, county };
}

export function parsePropertyTaxZipCounties(csv: string): Map<string, ZipCountyMatch[]> {
  const rows = parseCsvRows(csv.trim());
  const headers = rows.shift() ?? [];
  const index = (name: string) => headers.indexOf(name);
  const fields = {
    zip: index('zip'), countyFips: index('county_fips'), countyName: index('county_name'),
    landShare: index('land_share'), dominant: index('dominant')
  };
  if (Object.values(fields).some((field) => field < 0)) {
    throw new Error('Property-tax ZIP/county CSV is missing required columns.');
  }
  const matches = new Map<string, ZipCountyMatch[]>();
  for (const columns of rows) {
    const zip = columns[fields.zip] ?? '';
    const countyFips = columns[fields.countyFips] ?? '';
    const landShare = Number(columns[fields.landShare]);
    if (!/^\d{5}$/.test(zip) || !/^\d{5}$/.test(countyFips)
      || !Number.isFinite(landShare) || landShare < 0 || landShare > 1) continue;
    const rowsForZip = matches.get(zip) ?? [];
    rowsForZip.push({
      zip, countyFips, countyName: columns[fields.countyName] || countyFips,
      landShare, dominant: columns[fields.dominant] === '1'
    });
    matches.set(zip, rowsForZip);
  }
  return matches;
}

export function parsePropertyTaxCalculatorRates(csv: string): Map<string, PropertyTaxCalculatorRate> {
  const rows = parseCsvRows(csv.trim());
  const headers = rows.shift() ?? [];
  const index = (name: string) => headers.indexOf(name);
  const fields = {
    state: index('state'), countyName: index('county_name'), countyFips: index('county_fips'),
    rate: index('effective_rate'), retrievedOn: index('retrieved_on'), source: index('source_url')
  };
  if (Object.values(fields).some((field) => field < 0)) {
    throw new Error('Property-tax calculator-rate CSV is missing required columns.');
  }
  const rates = new Map<string, PropertyTaxCalculatorRate>();
  for (const columns of rows) {
    const state = columns[fields.state]?.toUpperCase() ?? '';
    const countyName = columns[fields.countyName]?.trim() ?? '';
    const countyFips = columns[fields.countyFips] ?? '';
    const effectiveRate = Number(columns[fields.rate]);
    if (!/^[A-Z]{2}$/.test(state) || !countyName || !/^\d{5}$/.test(countyFips)
      || !Number.isFinite(effectiveRate) || effectiveRate <= 0) continue;
    rates.set(countyFips, {
      state, countyName, countyFips, effectiveRate,
      retrievedOn: columns[fields.retrievedOn] ?? '',
      sourceUrl: columns[fields.source] || PROPERTY_TAX_CALCULATOR_SOURCE
    });
  }
  return rates;
}

const marketConfidence = (propertyCount: number): TaxBaselineConfidence =>
  propertyCount >= 10_000 ? 'high' : propertyCount >= 1_000 ? 'medium' : 'low';

const marketEvidence = (
  rate: PropertyTaxMarketRate,
  geographyLabel: string,
  matchDetail: string
): PropertyTaxEvidence => ({
  geography: rate.level,
  geographyLabel,
  effectiveRate: rate.effectiveRate,
  sourceLabel: 'AssessorSearch property records',
  sourceUrl: rate.sourceUrl,
  asOfLabel: rate.sourceAsOfDate || 'current property-record rollup',
  confidence: marketConfidence(rate.propertyCount),
  propertyCount: rate.propertyCount,
  matchDetail
});

export const propertyTaxBaselineFor = (
  address: string | null | undefined,
  baselines: PropertyTaxBaselines
): PropertyTaxBaseline | null => {
  const parsed = parseTaxAddress(address);
  const legacyZipMap = isBaselineCollection(baselines) ? baselines.zip : baselines;
  const zipBaseline = parsed.zip ? legacyZipMap.get(parsed.zip) ?? null : null;
  const evidence: PropertyTaxEvidence[] = [];
  const matchNotes: string[] = [];

  if (isBaselineCollection(baselines)) {
    const countyMatches = parsed.zip ? baselines.zipCounties.get(parsed.zip) ?? [] : [];
    const countyFips = new Set(countyMatches.map((match) => match.countyFips));

    if (parsed.city && parsed.state) {
      const allCityMatches = baselines.city.get(cityKey(parsed.state, parsed.city)) ?? [];
      const crosswalkMatches = allCityMatches.filter((rate) => countyFips.has(rate.countyFips));
      const usableCityMatches = crosswalkMatches.length > 0
        ? crosswalkMatches
        : allCityMatches.length === 1 ? allCityMatches : [];
      if (allCityMatches.length > 1 && crosswalkMatches.length === 0) {
        matchNotes.push(`City ${parsed.city}, ${parsed.state} spans multiple counties and the ZIP did not resolve it; city rates were omitted.`);
      }
      usableCityMatches.forEach((rate) => {
        const county = countyMatches.find((match) => match.countyFips === rate.countyFips);
        evidence.push(marketEvidence(
          rate,
          `${rate.name}, ${rate.state}`,
          county
            ? `Exact city/state; county supported by ZIP ${parsed.zip} crosswalk`
            : 'Exact city/state; only one matching city in the source'
        ));
      });
    }

    countyMatches.forEach((match) => {
      const rate = baselines.county.get(match.countyFips);
      if (rate) {
        evidence.push(marketEvidence(
          rate,
          `${match.countyName}, ${rate.state}`,
          `${match.dominant ? 'Dominant' : 'Secondary'} county for ZIP ${match.zip} by Census land overlap (${(match.landShare * 100).toFixed(1)}%)`
        ));
      }
      const calculatorRate = baselines.calculatorCounty.get(match.countyFips);
      if (calculatorRate) {
        evidence.push({
          geography: 'county',
          geographyLabel: `${calculatorRate.countyName}, ${calculatorRate.state}`,
          effectiveRate: calculatorRate.effectiveRate,
          sourceLabel: 'SmartAsset calculator',
          sourceUrl: calculatorRate.sourceUrl,
          asOfLabel: calculatorRate.retrievedOn
            ? `retrieved ${calculatorRate.retrievedOn}` : 'calculator page',
          confidence: 'medium',
          propertyCount: null,
          matchDetail: `${match.dominant ? 'Dominant' : 'Secondary'} county for ZIP ${match.zip}; county calculator effective rate`
        });
      }
    });
    if (countyMatches.length > 1) {
      matchNotes.push(`ZIP ${parsed.zip} crosses ${countyMatches.length} counties; all material matches are shown and the highest rate is used.`);
    }
  }

  if (zipBaseline) {
    evidence.push({
      geography: 'zip',
      geographyLabel: `ZIP ${zipBaseline.zip}`,
      effectiveRate: zipBaseline.effectiveRate,
      sourceLabel: 'U.S. Census ACS',
      sourceUrl: PROPERTY_TAX_BASELINE_SOURCE,
      asOfLabel: `${zipBaseline.vintage} ACS 5-year`,
      confidence: zipBaseline.confidence,
      propertyCount: null,
      matchDetail: 'Exact five-digit ZIP from the listing address'
    });
  }
  if (evidence.length === 0) return null;

  const selectedEvidence = [...evidence].sort((left, right) =>
    right.effectiveRate - left.effectiveRate
  )[0];
  const vintageMatch = selectedEvidence.asOfLabel.match(/\b(20\d{2})\b/);
  return {
    zip: parsed.zip ?? '',
    effectiveRate: selectedEvidence.effectiveRate,
    confidence: selectedEvidence.confidence,
    vintage: vintageMatch ? Number(vintageMatch[1]) : zipBaseline?.vintage ?? new Date().getFullYear(),
    selectedEvidence,
    evidence,
    matchNotes,
    aggregateTax: zipBaseline?.aggregateTax ?? null,
    aggregateHomeValue: zipBaseline?.aggregateHomeValue ?? null,
    relativeMarginOfError: zipBaseline?.relativeMarginOfError ?? null
  };
};

let cachedBaselines: Promise<PropertyTaxBaselineCollection> | null = null;

const loadText = async (path: string): Promise<string> => {
  const response = await fetch(chrome.runtime.getURL(path));
  if (!response.ok) throw new Error(`Could not load property-tax data ${path} (${response.status}).`);
  return response.text();
};

/** Shared lazy loader used by the side panel and spreadsheet export. */
export function loadPropertyTaxBaselines(): Promise<PropertyTaxBaselineCollection> {
  cachedBaselines ??= Promise.all([
    loadText(PROPERTY_TAX_BASELINE_PATH),
    loadText(PROPERTY_TAX_MARKET_RATES_PATH),
    loadText(PROPERTY_TAX_ZIP_COUNTIES_PATH),
    loadText(PROPERTY_TAX_CALCULATOR_RATES_PATH)
  ]).then(([zipCsv, marketCsv, crosswalkCsv, calculatorCsv]) => {
    const market = parsePropertyTaxMarketRates(marketCsv);
    return {
      zip: parsePropertyTaxBaselines(zipCsv),
      city: market.city,
      county: market.county,
      calculatorCounty: parsePropertyTaxCalculatorRates(calculatorCsv),
      zipCounties: parsePropertyTaxZipCounties(crosswalkCsv)
    };
  }).catch((error) => {
    cachedBaselines = null;
    throw error;
  });
  return cachedBaselines;
}
