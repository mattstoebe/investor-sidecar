import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const DEFAULT_MARKET_FILE = resolve('public/data/property-tax-market-rates.csv');
const DEFAULT_OUTPUT = resolve('public/data/property-tax-calculator-rates.csv');
const RETRIEVED_ON = new Date().toISOString().slice(0, 10);

// This is the complete domain, not a rate override list: every state page is processed by the
// same parser and county-FIPS matcher. Missing pages/rows simply produce no evidence.
const STATES = [
  ['AL', 'alabama'], ['AK', 'alaska'], ['AZ', 'arizona'], ['AR', 'arkansas'],
  ['CA', 'california'], ['CO', 'colorado'], ['CT', 'connecticut'], ['DE', 'delaware'],
  ['DC', 'district-of-columbia'], ['FL', 'florida'], ['GA', 'georgia'], ['HI', 'hawaii'],
  ['ID', 'idaho'], ['IL', 'illinois'], ['IN', 'indiana'], ['IA', 'iowa'], ['KS', 'kansas'],
  ['KY', 'kentucky'], ['LA', 'louisiana'], ['ME', 'maine'], ['MD', 'maryland'],
  ['MA', 'massachusetts'], ['MI', 'michigan'], ['MN', 'minnesota'], ['MS', 'mississippi'],
  ['MO', 'missouri'], ['MT', 'montana'], ['NE', 'nebraska'], ['NV', 'nevada'],
  ['NH', 'new-hampshire'], ['NJ', 'new-jersey'], ['NM', 'new-mexico'], ['NY', 'new-york'],
  ['NC', 'north-carolina'], ['ND', 'north-dakota'], ['OH', 'ohio'], ['OK', 'oklahoma'],
  ['OR', 'oregon'], ['PA', 'pennsylvania'], ['RI', 'rhode-island'],
  ['SC', 'south-carolina'], ['SD', 'south-dakota'], ['TN', 'tennessee'], ['TX', 'texas'],
  ['UT', 'utah'], ['VT', 'vermont'], ['VA', 'virginia'], ['WA', 'washington'],
  ['WV', 'west-virginia'], ['WI', 'wisconsin'], ['WY', 'wyoming']
];

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const key = process.argv[index];
  if (!key?.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
  args.set(key.slice(2), process.argv[index + 1]);
  index += 1;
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

const normalized = (value) => value
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/\bsaint\b/g, 'st')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const decodeHtml = (value) => value
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&quot;/gi, '"')
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/\s+/g, ' ')
  .trim();

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

function countyFipsLookup(marketCsv) {
  const rows = parseCsv(marketCsv);
  const headers = rows.shift() ?? [];
  const level = headers.indexOf('level');
  const state = headers.indexOf('state');
  const name = headers.indexOf('name');
  const fips = headers.indexOf('county_fips');
  if ([level, state, name, fips].some((index) => index < 0)) {
    throw new Error('Market-rate CSV is missing county matching fields.');
  }
  const lookup = new Map();
  rows.forEach((row) => {
    if (row[level] === 'county') lookup.set(`${row[state]}|${normalized(row[name])}`, row[fips]);
  });
  return lookup;
}

function countyRatesFromPage(html, state, pageUrl, fipsLookup) {
  const output = [];
  const seen = new Set();
  for (const match of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((cell) => decodeHtml(cell[1]));
    if (cells.length < 2) continue;
    const rateMatch = cells.at(-1)?.match(/^([0-9]+(?:\.[0-9]+)?)%$/);
    if (!rateMatch) continue;
    const countyName = cells[0];
    const countyFips = fipsLookup.get(`${state}|${normalized(countyName)}`);
    const effectiveRate = Number(rateMatch[1]) / 100;
    if (!countyFips || !Number.isFinite(effectiveRate) || effectiveRate <= 0 || seen.has(countyFips)) continue;
    seen.add(countyFips);
    output.push([
      state, countyName, countyFips, effectiveRate.toFixed(6), RETRIEVED_ON, pageUrl
    ]);
  }
  return output;
}

async function mapLimited(values, concurrency, work) {
  const results = new Array(values.length);
  let cursor = 0;
  async function worker() {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await work(values[index]);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

const marketFile = resolve(args.get('market-file') || DEFAULT_MARKET_FILE);
const fipsLookup = countyFipsLookup(await readFile(marketFile, 'utf8'));
const pageDirectory = args.get('page-dir') ? resolve(args.get('page-dir')) : null;

const stateRows = await mapLimited(STATES, 5, async ([state, slug]) => {
  const pageUrl = `https://smartasset.com/taxes/${slug}-property-tax-calculator`;
  try {
    const html = pageDirectory
      ? await readFile(resolve(pageDirectory, `${slug}.html`), 'utf8')
      : await fetch(pageUrl, { headers: { 'user-agent': 'InvestorSidecarTaxBaselineBuilder/1.0' } })
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.text();
        });
    const rows = countyRatesFromPage(html, state, pageUrl, fipsLookup);
    console.log(`${state}: ${rows.length} matched county calculator rates`);
    return rows;
  } catch (error) {
    console.warn(`${state}: skipped (${error instanceof Error ? error.message : String(error)})`);
    return [];
  }
});

const rows = stateRows.flat().sort((left, right) =>
  left[0].localeCompare(right[0]) || left[1].localeCompare(right[1]));
if (rows.length < 100) throw new Error(`Only ${rows.length} county rates matched; refusing to replace the bundled file.`);

const output = resolve(args.get('output') || DEFAULT_OUTPUT);
await mkdir(dirname(output), { recursive: true });
await writeFile(output, [
  ['state', 'county_name', 'county_fips', 'effective_rate', 'retrieved_on', 'source_url'],
  ...rows
].map((row) => row.map(csvCell).join(',')).join('\n') + '\n');
console.log(`Wrote ${rows.length.toLocaleString()} calculator county rates to ${output}`);
