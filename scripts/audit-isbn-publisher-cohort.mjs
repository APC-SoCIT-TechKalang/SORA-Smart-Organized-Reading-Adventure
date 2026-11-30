// Read-only publisher adapter benchmark. Run using Node 22+ with --experimental-strip-types.
// Store raw publisher pages outside git. Baseline sources are extracted with git archive.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [directory, baselineRoot, phase] = process.argv.slice(2);
if (!directory || !baselineRoot) throw new Error('Usage: audit-isbn-publisher-cohort.mjs <capture directory> <baseline root> [collect]');
const execute = promisify(execFile);
const adapterPath = 'apps/admin-dashboard/app/api/catalog/lookup/publisher-provider.ts';
const current = await import(pathToFileURL(resolve(adapterPath)));
const baseline = await import(pathToFileURL(resolve(baselineRoot, adapterPath)));
const manifest = join(directory, 'cohort.json');

if (phase === 'collect') {
  await mkdir(directory, { recursive: true });
  const index = current.parseYenEditionIndex(await readFile(join(directory, 'yen.xml'), 'utf8'));
  const slugs = ['higehiro-', 'death-march-to-the-parallel-world-rhapsody-vol-1-', 'my-youth-romantic-comedy-is-wrong-as-i-expected-vol-1-', 'rascal-does-not-dream-of-his-first-love-', 'the-saga-of-tanya-the-evil-vol-1-', 'overlord-vol-1-', 'overlord-vol-2-', 'the-holy-grail-of-eris-vol-1-', 'the-angel-next-door-spoils-me-rotten-vol-1-', '86-eighty-six-vol-1-', '86-eighty-six-vol-2-', 'bofuri-', 'the-npcs-in-this-village-sim-game-must-be-real-', 'wanyan-', 'spice-and-wolf-vol-1-', 'spice-and-wolf-vol-2-', 'wolf-and-parchment-', 'k-on-vol-1', 'silver-spoon-vol-1', 'silver-spoon-vol-2', 'yotsuba-vol-1', 'emma-vol-1', 'a-bride-s-story-vol-1', 'a-bride-s-story-vol-2', 'the-summer-hikaru-died-vol-1', 'bocchi-the-rock-vol-1', 'the-guy-she-was-interested-in-wasnt-a-guy-at-all', 'your-name', 'i-want-to-eat-your-pancreas', 'the-convenient-store-', 'words-bubble-up-like-soda-pop', 'josee-the-tiger-and-the-fish', 'three-days-of-happiness', 'the-cat-and-the-city', 'the-miracles-of-the-namiya-general-store', 'the-night-is-short-walk-on-girl'];
  const yen = [...new Map(slugs.flatMap(slug => {
    const matches = [...index].filter(([, url]) => new URL(url).pathname.replace(/^\/titles\/\d+-/, '').startsWith(slug));
    const match = matches.sort(([a], [b]) => a.localeCompare(b))[0];
    return match ? [match] : [];
  })).entries()].map(([isbn, url]) => ({ isbn, url, source: 'Yen' }));
  const category = await readFile(join(directory, 'prh-category.html'), 'utf8');
  const featured = [...category.matchAll(/book\/\?isbn=(\d{13})/g)].map(match => match[1]);
  const extra = ['9781646516544', '9781646516551', '9781646516568', '9781646092727', '9781642751376', '9781642751390', '9781632360563', '9781612622774', '9781632367709', '9781632363118', '9781632367299', '9781632368439', '9781648276224', '9781645052098', '9781642750663', '9781626921486', '9781626921405', '9781506704354', '9781506704361', '9781506727561', '9781506732944', '9781421587684', '9781421598222', '9781974709939', '9781421587189'];
  const distributor = [...new Set([...extra, ...featured])].map(isbn => ({ isbn, url: `https://www.penguinrandomhouseretail.com/book/?isbn=${isbn}`, source: 'PRH' }));
  const cases = [...yen, ...distributor];
  await Promise.all(['Yen', 'PRH'].map(async source => {
    for (const item of cases.filter(item => item.source === source)) {
      const start = performance.now();
      try {
        const { stdout } = await execute('curl.exe', ['-sSL', '--max-time', '14', '-w', '%{http_code}', '-o', join(directory, `${item.isbn}.html`), item.url]);
        item.status = Number(stdout);
      } catch (error) { item.status = 0; item.error = error.code; }
      item.fetchMs = Math.round(performance.now() - start);
      await new Promise(done => setTimeout(done, 250));
    }
  }));
  await writeFile(manifest, JSON.stringify(cases, null, 2));
}

const fields = ['title', 'authors', 'contributors', 'originalTitle', 'romanizedTitle', 'alternativeTitles', 'series', 'genres', 'themes', 'description', 'ageRating', 'publisher', 'imprint', 'publicationDate', 'volume', 'coverUrls', 'bookType', 'binding'];
const fieldsFilled = record => Object.fromEntries(fields.map(field => [field, Boolean(Array.isArray(record?.[field]) ? record[field].length : record?.[field]) ]));
const ratings = new Map([['e (everyone)', '0'], ['all ages', '0'], ['t (teen)', '13'], ['ot (older teen)', '16']]);
const cases = JSON.parse(await readFile(manifest, 'utf8'));
const results = [];
for (const item of cases) {
  const adapter = item.source === 'Yen' ? 'yenPressAdapter' : 'publisherAdapter';
  const html = item.status === 200 ? await readFile(join(directory, `${item.isbn}.html`), 'utf8') : '';
  const ratingLabels = [...html.matchAll(/<span>Age Rating<\/span>\s*<p[^>]*>([^<]+)<\/p>/gi)].map(match => match[1].trim().toLowerCase());
  // Use only publisher pages where all printed rating labels agree. Ambiguous
  // format panels are excluded from the rating accuracy denominator.
  const officialRating = item.source === 'Yen' && new Set(ratingLabels).size === 1 ? ratings.get(ratingLabels[0]) ?? null : null;
  const measure = module => {
    const start = performance.now();
    const record = module[adapter](html, item.isbn);
    return { record, parseMs: Number((performance.now() - start).toFixed(2)), filled: fieldsFilled(record) };
  };
  results.push({ ...item, officialRating, before: measure(baseline), after: measure(current) });
}
const percentile = (values, quantile) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * quantile) - 1];
const summarize = phase => ({
  accepted: results.filter(row => row[phase].record).length,
  publisherRatingMatches: results.filter(row => row.officialRating !== null && row[phase].record?.ageRating === row.officialRating).length,
  requiredFieldsStillMissing: Object.fromEntries(['title', 'authors', 'genres', 'ageRating', 'bookType'].map(field => [field, results.filter(row => !row[phase].filled[field]).length])),
  parseP50Ms: percentile(results.map(row => row[phase].parseMs), 0.5),
  parseP95Ms: percentile(results.map(row => row[phase].parseMs), 0.95),
  fields: Object.fromEntries(fields.map(field => [field, results.filter(row => row[phase].filled[field]).length])),
});
await writeFile(join(directory, 'adapter-results.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ cases: results.length, verifiedRatingCases: results.filter(row => row.officialRating !== null).length,
  fetchP50Ms: percentile(results.map(row => row.fetchMs), 0.5), fetchP95Ms: percentile(results.map(row => row.fetchMs), 0.95),
  before: summarize('before'), after: summarize('after') }, null, 2));
