import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEnrichmentPlan, applyEvidenceSuggestions, validateEvidenceSuggestions } from '../app/api/catalog/lookup/evidence-enrichment.ts';
import { enrichFromEvidence } from '../app/api/catalog/lookup/evidence-provider.ts';
import { openLibraryAdapter, toFormMetadata } from '../app/api/catalog/lookup/metadata.ts';

test('Luna receives only requested evidence and can populate a verified creator without a synopsis', async () => {
  const isbn = '9781421587684';
  const edition = openLibraryAdapter({ title: 'Fixture Series 3: Subtitle' }, isbn);
  const form = toFormMetadata(edition);
  const { tasks } = buildEnrichmentPlan(form, [{
    source: 'Verified edition fixture', scope: 'edition', url: 'https://example.test/edition',
    metadata: { ...edition, authors: ['Confirmed Creator'] },
  }]);
  assert.equal(form.volume_number, '3');
  assert.deepEqual(tasks.map(item => item.field), ['author']);
  const [citation] = tasks[0].evidence;
  const proposal = { field: 'author', value: citation.excerpt, quote: citation.excerpt, evidenceId: citation.id };
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  try {
    process.env.OPENROUTER_API_KEY = 'test-only';
    delete process.env.CATALOG_OPENROUTER_MODEL;
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      assert.equal(body.model, 'openai/gpt-6-luna');
      assert.match(body.messages[0].content, /https:\/\/example\.test\/edition/);
      const content = JSON.stringify({ suggestions: [proposal] });
      return Response.json({ choices: [{ message: { content } }] });
    };
    const output = await enrichFromEvidence(tasks, true);
    assert.equal(output?.length, 1);
    applyEvidenceSuggestions(form, output ?? []);
    assert.equal(form.author, 'Confirmed Creator');
    assert.deepEqual(validateEvidenceSuggestions([{ ...proposal, value: 'Invented Creator' }], tasks), []);
  } finally { globalThis.fetch = originalFetch; process.env = originalEnv; }
});
