// Replay the real Next lookup handlers over a previously captured publisher
// cohort. Supabase auth is a read-only fixture; uncaptured providers miss.
// No production credentials, network requests, or paid AI calls are used.
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';

const [capture, baseline] = process.argv.slice(2);
if (!capture || !baseline) throw Error('Usage: node scripts/replay-isbn-lookup.mjs <capture directory> <baseline directory>');
const root = resolve('.');
const requireLocal = createRequire(join(root, 'apps/admin-dashboard/package.json'));
const ts = requireLocal('typescript');
const recorded = existsSync(join(capture, 'responses'));
const rows = recorded ? JSON.parse(readFileSync(join(capture, 'isbns.json'), 'utf8').replace(/^\uFEFF/, '')).map(isbn => ({isbn})) : JSON.parse(readFileSync(join(capture, 'cohort.json'), 'utf8'));
const publisherPages = new Map(rows.filter(row => row.status === 200).map(row => [row.isbn, { ...row, html: readFileSync(join(capture, `${row.isbn}.html`), 'utf8') }]));
const index = existsSync(join(capture, 'yen.xml')) ? readFileSync(join(capture, 'yen.xml'), 'utf8') : '';
const capturedResponse = url => {
  const id = createHash('sha256').update(String(url)).digest('hex');
  const file = join(capture, 'responses', id + '.json');
  if (!recorded || !existsSync(file)) return null;
  const details = JSON.parse(readFileSync(file, 'utf8'));
  return new Response(details.status === 204 ? null : readFileSync(join(capture, 'responses', id + '.body')), { status: details.status, headers: details.headers });
};
const fields = ['title', 'author', 'contributors', 'original_title', 'romanized_title', 'alternative_titles', 'series_name', 'volume_number', 'publisher', 'imprint', 'publication_date', 'book_type', 'format', 'binding', 'age_rating', 'genres', 'themes', 'demographic', 'description', 'cover_image_url'];
const required = ['title', 'author', 'age_rating', 'genres', 'book_type'];
const filled = (metadata, field) => Boolean(metadata?.[field] && (field !== 'book_type' || ['Manga', 'Light Novel', 'Adult Manga'].includes(metadata[field])));

function system(codeRoot) {
  let counters = {};
  const imports = new Map();
  const supabaseRead = () => {
    const empty = { data: null, error: null };
    const query = { select: () => query, eq: () => query, ilike: () => query, is: () => query, order: () => query, limit: () => query, maybeSingle: async () => empty, then: resolveQuery => resolveQuery(empty) };
    const client = { auth: { getUser: async () => ({ data: { user: { id: 'replay-librarian' } }, error: null }) }, rpc: async () => ({ data: true, error: null }), from: () => query, schema: () => client };
    return client;
  };
  async function replayFetch(address) {
    const url = new URL(address);
    counters[url.hostname] = (counters[url.hostname] ?? 0) + 1;
    if (recorded) return capturedResponse(address) ?? new Response(null, { status: 404 });
    if (url.hostname === 'yenpress.com' && url.pathname === '/sitemap.xml') return new Response(index);
    const isbn = url.searchParams.get('isbn') || url.pathname.match(/^\/titles\/(\d{13})-/)?.[1];
    const page = publisherPages.get(isbn);
    if (page && (url.hostname === 'yenpress.com' && page.source === 'Yen' || url.hostname === 'www.penguinrandomhouseretail.com' && page.source === 'PRH')) return new Response(page.html);
    return new Response(null, { status: 404 });
  }
  function load(file) {
    if (imports.has(file)) return imports.get(file).exports;
    const module = { exports: {} };
    imports.set(file, module);
    const js = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const require = name => {
      if (name === 'next/server') return { NextResponse: Response };
      if (name === 'next/cache') return { unstable_cache: callback => callback };
      if (name === '@supabase/supabase-js') return { createClient: supabaseRead };
      if (name.endsWith('/catalog-provider-fetch')) return { catalogProviderFetch: replayFetch };
      if (name.endsWith('/catalog-provider-fetch.ts')) return { catalogProviderFetch: replayFetch };
      if (!name.startsWith('.')) return requireLocal(name);
      const target = resolve(dirname(file), name);
      return load(existsSync(target) ? target : `${target}.ts`);
    };
    runInNewContext(js, { exports: module.exports, require, AbortSignal, Date, URL, Response, Request, Headers, TextDecoder, performance, fetch: replayFetch, console: { info() {}, warn() {}, error(...args) { console.error(...args); } }, process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fixture' } } }, { filename: file });
    return module.exports;
  }
  const { POST } = load(join(codeRoot, 'apps/admin-dashboard/app/api/catalog/lookup/route.ts'));
  return async isbn => {
    counters = {};
    const start = performance.now();
    const result = await POST(new Request('http://localhost/api/catalog/lookup', { method: 'POST', headers: { authorization: 'Bearer fixture' }, body: JSON.stringify({ isbn, seriesBatch: true }) }));
    const payload = await result.json();
    return { status: result.status, metadata: payload.metadata, review: payload.reviewFields ?? [], enrichment: payload.enrichment, calls: counters, latencyMs: performance.now() - start };
  };
}

const before = system(resolve(baseline));
const after = system(root);
const results = [];
for (const row of rows) results.push({ isbn: row.isbn, source: row.url, before: await before(row.isbn), after: await after(row.isbn) });
const summarize = phase => {
  const group = results.map(row => row[phase]);
  const latencies = group.map(item => item.latencyMs).sort((a, b) => a - b);
  const calls = Object.fromEntries([...new Set(group.flatMap(item => Object.keys(item.calls)))].map(host => [host, group.reduce((sum, item) => sum + (item.calls[host] ?? 0), 0)]));
  return {
    successes: group.filter(item => item.status === 200).length,
    fields: Object.fromEntries(fields.map(field => [field, group.filter(item => filled(item.metadata, field)).length])),
    missingRequired: Object.fromEntries(required.map(field => [field, group.filter(item => !filled(item.metadata, field)).length])),
    reviewRows: group.filter(item => item.review.length).length,
    p50ReplayMs: Math.round(latencies[Math.ceil(latencies.length * 0.5) - 1]),
    p95ReplayMs: Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1]), calls,
  };
};
writeFileSync(join(capture, 'lookup-replay.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ cases: results.length, before: summarize('before'), after: summarize('after') }, null, 2));
