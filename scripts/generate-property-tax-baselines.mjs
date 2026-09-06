import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const VINTAGE = 2024;
const BASE_URL = `https://www2.census.gov/programs-surveys/acs/summary_file/${VINTAGE}/table-based-SF/data/5YRData`;
const VALUE_URL = `${BASE_URL}/acsdt5y${VINTAGE}-b25082.dat`;
const TAX_URL = `${BASE_URL}/acsdt5y${VINTAGE}-b25090.dat`;
const DEFAULT_OUTPUT = resolve('public/data/property-tax-baselines.csv');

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
  if (!response.ok) throw new Error(`Census download failed (${response.status}): ${url}`);
  return response.text();
}

function parseZctaTable(text, estimateField, marginField) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines.shift()?.split('|') ?? [];
  const geoIndex = headers.indexOf('GEO_ID');
  const estimateIndex = headers.indexOf(estimateField);
  const marginIndex = headers.indexOf(marginField);
  if (geoIndex < 0 || estimateIndex < 0 || marginIndex < 0) {
    throw new Error(`Missing expected Census fields: ${estimateField}, ${marginField}`);
  }

  const rows = new Map();
  for (const line of lines) {
    const columns = line.split('|');
    const match = columns[geoIndex]?.match(/^860Z200US(\d{5})$/);
    if (!match) continue;
    const estimate = Number(columns[estimateIndex]);
    const margin = Number(columns[marginIndex]);
    if (!Number.isFinite(estimate) || estimate < 0) continue;
    rows.set(match[1], {
      estimate,
      margin: Number.isFinite(margin) && margin >= 0 ? margin : null
    });
  }
  return rows;
}

function confidenceFor(tax, value) {
  if (tax.estimate <= 0 || value.estimate <= 0 || tax.margin === null || value.margin === null) {
    return { relativeMoe: null, confidence: 'low' };
  }
  // ACS margins are 90% intervals. This ratio approximation intentionally ignores
  // covariance; retaining the raw MOEs in the CSV keeps the quality judgment auditable.
  const relativeMoe = Math.sqrt(
    (tax.margin / tax.estimate) ** 2 + (value.margin / value.estimate) ** 2
  );
  return {
    relativeMoe,
    confidence: relativeMoe <= 0.10 ? 'high' : relativeMoe <= 0.25 ? 'medium' : 'low'
  };
}

const valueText = await sourceText(args.get('value-file'), VALUE_URL);
const taxText = await sourceText(args.get('tax-file'), TAX_URL);
const values = parseZctaTable(valueText, 'B25082_E001', 'B25082_M001');
const taxes = parseZctaTable(taxText, 'B25090_E001', 'B25090_M001');

const outputRows = [];
for (const [zip, value] of values) {
  const tax = taxes.get(zip);
  if (!tax || value.estimate <= 0 || tax.estimate < 0) continue;
  const rate = tax.estimate / value.estimate;
  if (!Number.isFinite(rate) || rate < 0) continue;
  const quality = confidenceFor(tax, value);
  outputRows.push([
    zip,
    rate.toFixed(8),
    String(tax.estimate),
    String(value.estimate),
    tax.margin === null ? '' : String(tax.margin),
    value.margin === null ? '' : String(value.margin),
    quality.relativeMoe === null ? '' : quality.relativeMoe.toFixed(6),
    quality.confidence,
    String(VINTAGE)
  ]);
}
outputRows.sort((left, right) => left[0].localeCompare(right[0]));

const output = resolve(args.get('output') || DEFAULT_OUTPUT);
await mkdir(dirname(output), { recursive: true });
const header = [
  'zip', 'effective_rate', 'aggregate_tax', 'aggregate_home_value',
  'tax_margin_of_error', 'home_value_margin_of_error', 'relative_margin_of_error',
  'confidence', 'vintage'
];
await writeFile(output, [header, ...outputRows].map((row) => row.join(',')).join('\n') + '\n');
console.log(`Wrote ${outputRows.length.toLocaleString()} ZCTA tax baselines to ${output}`);
console.log(`Sources: ${VALUE_URL} and ${TAX_URL}`);
