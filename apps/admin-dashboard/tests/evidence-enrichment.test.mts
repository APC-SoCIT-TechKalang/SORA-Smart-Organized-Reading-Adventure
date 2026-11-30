import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEvidenceSuggestions, buildEnrichmentPlan, validateEvidenceSuggestions, type EvidenceRecord } from '../app/api/catalog/lookup/evidence-enrichment.ts';
import { enrichFromEvidence, type EnrichmentDiagnostics } from '../app/api/catalog/lookup/evidence-provider.ts';
import { emptyBookMetadata, toFormMetadata } from '../app/api/catalog/lookup/metadata.ts';
import { corroboratedAdaptation } from '../app/api/catalog/lookup/series-providers.ts';

const isbn = '9781642751376';
const fixture = (patch = {}): EvidenceRecord => ({ scope: 'edition', source: 'Publisher fixture', metadata: { ...emptyBookMetadata(isbn), officialEdition: true, ...patch } });
const form = () => toFormMetadata(emptyBookMetadata(isbn));

test('aliases and rated edition data can be enriched without a synopsis', () => {
  const metadata = form();
  const { tasks } = buildEnrichmentPlan(metadata, [fixture({ alternativeTitles: ['Recorded Alias'], editionLabels: { age_rating: ['OT (Older Teen)'] } })]);
  assert.deepEqual(tasks.map(item => item.field), ['alternative_titles', 'age_rating']);
  const [alias, rating] = tasks.map(task => task.evidence[0]);
  const output = validateEvidenceSuggestions([
    { field: 'alternative_titles', evidenceId: alias.id, value: 'Invented Alias', quote: alias.excerpt },
    { field: 'alternative_titles', evidenceId: alias.id, value: alias.excerpt, quote: alias.excerpt },
    { field: 'age_rating', evidenceId: rating.id, value: '13', quote: rating.excerpt },
    { field: 'age_rating', evidenceId: rating.id, value: '16', quote: rating.excerpt },
  ], tasks);
  applyEvidenceSuggestions(metadata, output);
  assert.equal(output.length, 2);
  assert.equal(metadata.age_rating, '16');
  assert.equal(metadata.alternative_titles, 'Recorded Alias');
});

test('conflicting ratings, contributor roles and unrelated edition fields cannot be invented', () => {
  const metadata = form();
  const { tasks, ratingIssue } = buildEnrichmentPlan(metadata, [
    fixture({ contributors: ['A Name (Translator)'], editionLabels: { age_rating: ['Teen', 'Mature (18+)'] } }),
    fixture({ isbn13: '9781642751390', volume: '2', publisher: 'Different edition' }),
  ]);
  assert.equal(ratingIssue, true);
  assert.deepEqual(tasks.map(item => item.field), ['contributors']);
  const [credit] = tasks[0].evidence;
  assert.deepEqual(validateEvidenceSuggestions([{ field: 'contributors', value: 'A Name (Author)', quote: credit.excerpt, evidenceId: credit.id }], tasks), []);
  assert.equal(buildEnrichmentPlan(metadata, [fixture()]).tasks.length, 0);
});

test('short translations require review, while English synopsis extraction cannot add new plot', () => {
  const metadata = form();
  const foreign = 'Une fille dans une forêt.';
  metadata.description = foreign;
  let { tasks } = buildEnrichmentPlan(metadata, [fixture({ description: foreign })]);
  const citation = tasks.find(item => item.field === 'description')!.evidence[0];
  const translated = validateEvidenceSuggestions([{ field: 'description', value: 'A girl in a forest.', quote: foreign, evidenceId: citation.id, operation: 'translate' }], tasks);
  assert.equal(translated[0]?.review, true);
  const english = 'Two friends investigate a mystery. They visit a library.';
  metadata.description = english;
  ({ tasks } = buildEnrichmentPlan(metadata, [fixture({ description: english })], { recheck: true }));
  const source = tasks.find(item => item.field === 'description')!.evidence[0];
  const output = validateEvidenceSuggestions([
    { field: 'description', value: 'Two friends investigate a mystery.', quote: 'Two friends investigate a mystery.', evidenceId: source.id },
    { field: 'description', value: 'They discover a murderer.', quote: 'They visit a library.', evidenceId: source.id },
  ], tasks);
  assert.deepEqual(output.map(item => item.value), ['Two friends investigate a mystery.']);
});

test('each generated genre needs its own supporting story evidence', () => {
  const { tasks } = buildEnrichmentPlan(form(), [fixture({ description: 'They join a volleyball team.' })]);
  const citation = tasks.find(item => item.field === 'genres')!.evidence[0];
  const output = validateEvidenceSuggestions(['Sports', 'Romance'].map(value => ({ field: 'genres', value, quote: 'volleyball', evidenceId: citation.id })), tasks);
  assert.deepEqual(output.map(item => [item.value, item.review]), [['Sports', true]]);
});

test('unknown adaptation requires agreement and a creator from the exact edition', () => {
  const base = fixture({ bookType: 'Other', authors: ['A Creator'] }).metadata;
  const manga = fixture({ bookType: 'Manga', authors: ['A Creator'] }).metadata;
  const novel = { ...manga, bookType: 'Light Novel' };
  const a = { source: 'A', status: 200, metadata: manga };
  const b = { source: 'B', status: 200, metadata: manga };
  assert.equal(corroboratedAdaptation(base, [a, b]), 'Manga');
  assert.equal(corroboratedAdaptation(base, [a, { ...b, metadata: novel }]), 'Other');
  assert.equal(corroboratedAdaptation({ ...base, authors: ['Another Writer'] }, [a, b]), 'Other');
});

test('identical in-flight requests share one model attempt and exceptions use the enabled fallback', async () => {
  const oldFetch = globalThis.fetch;
  const previous = { ...process.env };
  const { tasks } = buildEnrichmentPlan(form(), [fixture({ alternativeTitles: ['Shared Alias'] })]);
  const alias = tasks[0].evidence[0];
  const calls: string[] = [];
  try {
    Object.assign(process.env, { OPENROUTER_API_KEY: 'fixture', CATALOG_GEMINI_FALLBACK: '1', GEMINI_API_KEY: 'fixture' });
    globalThis.fetch = async (address) => {
      const host = new URL(String(address)).hostname;
      calls.push(host);
      if (host === 'openrouter.ai') throw new TypeError('simulated network exception');
      const text = JSON.stringify({ suggestions: [{ field: 'alternative_titles', value: alias.excerpt, quote: alias.excerpt, evidenceId: alias.id }] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    };
    const diagnostics: EnrichmentDiagnostics = { status: 'not_requested', invoked: false };
    const results = await Promise.all([enrichFromEvidence(tasks, false, diagnostics), enrichFromEvidence(tasks)]);
    assert.deepEqual(calls, ['openrouter.ai', 'generativelanguage.googleapis.com']);
    assert.equal(results[0]?.[0].value, 'Shared Alias');
    assert.deepEqual(results[0], results[1]);
    assert.equal(diagnostics.invoked, true);
    assert.equal(diagnostics.provider, 'Gemini');
    assert.equal(diagnostics.status, 'completed');
    assert.equal(diagnostics.accepted, 1);
  } finally { globalThis.fetch = oldFetch; process.env = previous; }
});

test('series classifications reuse confirmed work evidence across ISBNs without leaking to another work', async () => {
  const previous = { ...process.env };
  const originalFetch = globalThis.fetch;
  const source = { ...fixture({ description: 'The characters train for volleyball.' }), source: 'Jikan', scope: 'series' as const, url: 'https://myanimelist.net/manga/987654' };
  const plan = (isbn: string, url = source.url) => buildEnrichmentPlan({ ...form(), isbn }, [{ ...source, url }], { bulk: false }).tasks.filter(item => item.field === 'genres');
  let calls = 0;
  try {
    process.env.OPENROUTER_API_KEY = 'fixture';
    globalThis.fetch = async (_url, options) => {
      calls++;
      const prompt = JSON.parse(String(options?.body)).messages[0].content;
      const tasks = JSON.parse(prompt.slice(prompt.indexOf('\n') + 1));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ suggestions: [
        { field: 'genres', value: 'Sports', evidenceId: tasks[0].evidence[0].id, quote: 'volleyball' },
      ] }) } }] });
    };
    assert.equal((await enrichFromEvidence(plan(isbn)))?.[0].value, 'Sports');
    assert.equal((await enrichFromEvidence(plan('9781642751390')))?.[0].value, 'Sports');
    assert.equal(calls, 1);
    await enrichFromEvidence(plan('9781642751390', 'https://myanimelist.net/manga/987655'));
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; process.env = previous; }
});
