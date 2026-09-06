import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const ASSESSOR_EXPORT_DATE = '2026-06-18';
const ASSESSOR_BASE = `https://assessorsearch.com/data-downloads/property-tax-pressure/${ASSESSOR_EXPORT_DATE}`;
const CITY_URL = `${ASSESSOR_BASE}/property-tax-pressure-cities.csv`;
const COUNTY_URL = `${ASSESSOR_BASE}/property-tax-pressure-counties.csv`;
const ZCTA_COUNTY_URL =
  'https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt';
const DEFAULT_RATES_OUTPUT = resolve('public/data/property-tax-market-rates.csv');
const DEFAULT_CROSSWALK_OUTPUT = resolve('public/data/property-tax-zip-counties.csv');

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const key = process.argv[index];
  if (!key?.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
  args.set(key.slice(2), process.argv[index + 1]);
  index += 1;
}

async function sourceText(file, url) {
  if (file) return readFile(resolve(file), 'utf8');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Property-tax source download failed (${response.status}): ${url}`);
  return response.text();
}

function parseCsv(text) {
  const rows = [];
  let row = [];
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

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

function compactRates(text, expectedLevel) {
  const rows = parseCsv(text);
  const headers = rows.shift() ?? [];
  const at = (name) => headers.indexOf(name);
  const indexes = {
    level: at('GEO_LEVEL'), state: at('STATE'), county: at('COUNTY'),
    countyFips: at('COUNTY_FIPS'), city: at('CITY'), rate: at('MEDIAN_EFFECTIVE_TAX_RATE'),
    count: at('TAX_METRIC_PROPERTY_COUNT'), asOf: at('SOURCE_AS_OF_DATE'), source: at('SOURCE_URL')
  };
  if (Object.values(indexes).some((index) => index < 0)) {
    throw new Error(`AssessorSearch ${expectedLevel} CSV is missing expected columns.`);
  }

  return rows.flatMap((row) => {
    if (row[indexes.level] !== expectedLevel) return [];
    const state = row[indexes.state]?.trim().toUpperCase();
    const countyFips = row[indexes.countyFips]?.trim();
    const effectiveRate = Number(row[indexes.rate]);
    const propertyCount = Number(row[indexes.count]);
    const rawName = expectedLevel === 'city' ? row[indexes.city] : row[indexes.county]?.split(',')[0];
    const name = rawName?.trim();
    if (!/^[A-Z]{2}$/.test(state) || !/^\d{5}$/.test(countyFips) || !name
      || !Number.isFinite(effectiveRate) || effectiveRate <= 0
      || !Number.isFinite(propertyCount) || propertyCount <= 0) return [];
    return [[
      expectedLevel, state, name, countyFips, effectiveRate.toFixed(6), String(propertyCount),
      row[indexes.asOf]?.trim(), row[indexes.source]?.trim()
    ]];
  });
}

function compactCrosswalk(text) {
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const headers = lines.shift()?.split('|') ?? [];
  const zipIndex = headers.indexOf('GEOID_ZCTA5_20');
  const zctaLandIndex = headers.indexOf('AREALAND_ZCTA5_20');
  const countyIndex = headers.indexOf('GEOID_COUNTY_20');
  const countyNameIndex = headers.indexOf('NAMELSAD_COUNTY_20');
  const partLandIndex = headers.indexOf('AREALAND_PART');
  if ([zipIndex, zctaLandIndex, countyIndex, countyNameIndex, partLandIndex].some((index) => index < 0)) {
    throw new Error('Census ZCTA-to-county file is missing expected columns.');
  }

  const grouped = new Map();
  for (const line of lines) {
    const row = line.split('|');
    const zip = row[zipIndex];
    const countyFips = row[countyIndex];
    const totalLand = Number(row[zctaLandIndex]);
    const partLand = Number(row[partLandIndex]);
    if (!/^\d{5}$/.test(zip) || !/^\d{5}$/.test(countyFips)
      || !Number.isFinite(totalLand) || totalLand <= 0
      || !Number.isFinite(partLand) || partLand < 0) continue;
    const entry = {
      zip,
      countyFips,
      countyName: row[countyNameIndex]?.trim() || countyFips,
      landShare: partLand / totalLand
    };
    const matches = grouped.get(zip) ?? [];
    matches.push(entry);
    grouped.set(zip, matches);
  }

  const output = [];
  for (const matches of grouped.values()) {
    matches.sort((left, right) => right.landShare - left.landShare);
    matches.forEach((entry, index) => {
      // Preserve meaningful cross-county ZIPs, but discard tiny boundary slivers that would
      // otherwise inject an unrelated county rate into a conservative maximum.
      if (index > 0 && entry.landShare < 0.05) return;
      output.push([
        entry.zip, entry.countyFips, entry.countyName,
        entry.landShare.toFixed(6), index === 0 ? '1' : '0'
      ]);
    });
  }
  return output.sort((left, right) => left[0].localeCompare(right[0]) || right[3].localeCompare(left[3]));
}

const [cityText, countyText, crosswalkText] = await Promise.all([
  sourceText(args.get('city-file'), CITY_URL),
  sourceText(args.get('county-file'), COUNTY_URL),
  sourceText(args.get('crosswalk-file'), ZCTA_COUNTY_URL)
]);

const rates = [
  ...compactRates(cityText, 'city'),
  ...compactRates(countyText, 'county')
].sort((left, right) => left[1].localeCompare(right[1]) || left[0].localeCompare(right[0])
  || left[2].localeCompare(right[2]) || left[3].localeCompare(right[3]));
const crosswalk = compactCrosswalk(crosswalkText);

const ratesOutput = resolve(args.get('rates-output') || DEFAULT_RATES_OUTPUT);
const crosswalkOutput = resolve(args.get('crosswalk-output') || DEFAULT_CROSSWALK_OUTPUT);
await Promise.all([mkdir(dirname(ratesOutput), { recursive: true }), mkdir(dirname(crosswalkOutput), { recursive: true })]);
await Promise.all([
  writeFile(ratesOutput, [
    ['level', 'state', 'name', 'county_fips', 'effective_rate', 'property_count', 'source_as_of_date', 'source_url'],
    ...rates
  ].map((row) => row.map(csvCell).join(',')).join('\n') + '\n'),
  writeFile(crosswalkOutput, [
    ['zip', 'county_fips', 'county_name', 'land_share', 'dominant'],
    ...crosswalk
  ].map((row) => row.map(csvCell).join(',')).join('\n') + '\n')
]);

console.log(`Wrote ${rates.length.toLocaleString()} city/county rates to ${ratesOutput}`);
console.log(`Wrote ${crosswalk.length.toLocaleString()} ZIP/county relationships to ${crosswalkOutput}`);
console.log(`Sources: ${CITY_URL}, ${COUNTY_URL}, and ${ZCTA_COUNTY_URL}`);
