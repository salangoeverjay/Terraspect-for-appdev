// Captures the public GET responses of the Laravel app as golden fixtures for contract tests.
// Usage: node scripts/capture-laravel-fixtures.mjs   (LARAVEL_BASE_URL overrides the base URL)
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = (process.env.LARAVEL_BASE_URL ?? 'https://terraspec-laravel.vercel.app').replace(/\/$/, '');
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/fixtures/laravel');
const TIMEOUT_MS = 60_000;

const ANALYSIS_TYPES = ['commercial', 'residential', 'industrial', 'agricultural', 'reforestation'];

/** Each entry: [path, query]. Query values may be arrays (sent as key[]=v, like the React screens do). */
const requests = [
  ['/barangays', {}],
  ['/barangays/1/profile', {}],
  ['/barangays/20/profile', {}],
  ['/barangays/9999/profile', {}],
  ['/zoning/query', {}],
  ['/zoning/query', { 'zones': ['GR', 'R-1'], hazard: 'any' }],
  ['/zoning/query', { 'zones': ['C', 'GC'], hazard: 'any' }],
  ['/zoning/query', { 'zones': ['MG'], hazard: 'any' }],
  ['/zoning/query', { 'zones': ['GR', 'R-1', 'C', 'GC', 'I', 'INS'], hazard: 'flood' }],
  ['/zoning/query', { 'zones': ['PA'], barangays: [12], hazard: 'landslide', min_area_ha: 1 }],
  ['/zoning/query', { hazard: 'hazard_free' }],
  ['/zoning/query', { hazard: 'bogus' }],
  ['/environmental/summary', {}],
  ['/reforestation', {}],
  ['/reforestation/sites', {}],
  // {id} is a zone_unit_id; 4 and 11 are the study area, 12 is outside it
  ...[4, 11, 12].flatMap((id) => [[`/reforestation/${id}/match`, {}], [`/reforestation/${id}/report`, {}]]),
  ['/suitability', {}],
  ['/suitability/summary', {}],
  ...ANALYSIS_TYPES.map((t) => ['/suitability/rankings', { analysis_type: t }]),
  ['/suitability/rankings', {}],
  ['/suitability/rankings', { analysis_type: 'bogus' }],
  ...ANALYSIS_TYPES.map((t) => ['/suitability/breakdown', { analysis_type: t, zone_unit_id: 4 }]),
  ['/suitability/breakdown', { analysis_type: 'reforestation', zone_unit_id: 12 }],
  ['/suitability/breakdown', { analysis_type: 'commercial' }],
  ['/suitability/4', {}],
  ['/suitability/12', {}],
  ['/suitability/9999', {}],
  ...ANALYSIS_TYPES.map((t) => ['/suitability/compare', { analysis_type: t }]),
  ...ANALYSIS_TYPES.map((t) => ['/suitability/sensitivity', { analysis_type: t }]),
  ['/api/dashboard-stats', {}],
];

function buildQueryString(query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      value.forEach((v) => params.append(`${key}[]`, String(v)));
    } else {
      params.set(key, String(value));
    }
  }
  return params.toString();
}

function fixtureName(requestPath, query) {
  const base = requestPath.replace(/^\//, '').replace(/\//g, '__');
  const suffix = Object.entries(query)
    .map(([k, v]) => `${k}-${Array.isArray(v) ? v.join('+') : v}`)
    .join('__');
  const raw = suffix ? `${base}__${suffix}` : base;
  return `${raw.replace(/[^A-Za-z0-9_+.-]/g, '_')}.json`;
}

async function fetchOnce(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: response.status, text: await response.text(), contentType: response.headers.get('content-type') ?? '' };
}

async function fetchWithRetry(url) {
  try {
    const result = await fetchOnce(url);
    if (result.status < 500) return result;
    console.warn(`  ${result.status}, retrying once`);
  } catch (error) {
    console.warn(`  ${error.message}, retrying once`);
  }
  return fetchOnce(url);
}

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

const index = [];
let failures = 0;

for (const [requestPath, query] of requests) {
  const queryString = buildQueryString(query);
  const url = `${BASE_URL}${requestPath}${queryString ? `?${queryString}` : ''}`;
  process.stdout.write(`GET ${requestPath}${queryString ? `?${queryString}` : ''} ... `);

  const { status, text, contentType } = await fetchWithRetry(url);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    console.log(`${status} NOT JSON (${contentType})`);
    failures += 1;
    continue;
  }

  const file = fixtureName(requestPath, query);
  const request = { method: 'GET', path: requestPath, query };
  await writeFile(path.join(OUT_DIR, file), `${JSON.stringify({ request, status, body }, null, 2)}\n`);
  index.push({ file, request, status });
  console.log(status);
}

await writeFile(path.join(OUT_DIR, 'index.json'), `${JSON.stringify({ baseUrl: BASE_URL, fixtures: index }, null, 2)}\n`);
console.log(`\n${index.length} fixtures written to ${OUT_DIR}${failures ? `, ${failures} non-JSON responses skipped` : ''}`);
if (failures) process.exit(1);
