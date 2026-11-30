import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as metadata from '../app/api/catalog/lookup/metadata.ts';
import * as titles from '../lib/catalog-title.ts';

test('an exact ISBN subtitle and a Luna creator suggestion reach the registration metadata', async () => {
  const edition = metadata.openLibraryAdapter({
    title: 'Haikyu!! 3: Go, Team Karasuno!', publishers: ['SHONEN JUMP', 'viz media'],
    subject: ['Comics & Graphic Novels'], author_name: [],
  }, '9781421587684');
  assert.equal(edition.series, 'Haikyu!!');
  assert.equal(edition.volume, '3');
  const form = metadata.toFormMetadata(edition);
  assert.equal(form.title, 'Haikyu!!, Vol. 3');
  assert.equal(form.author, '');
  form.genres = 'Sports';

  const rawLuna = {
    display_title: 'Haikyu!!, Vol. 3', display_author: 'Haruichi Furudate',
    display_series: 'Haikyu!!', display_volume: '3', book_type: 'Manga',
    genres: 'Sports, Comedy, Drama', themes: 'Teamwork', demographic: 'Shonen',
    age_rating: '', description: '', confidence: 'medium',
  };
  let sent: Record<string, any> = {};
  const module = { exports: {} as Record<string, any> };
  const source = ts.transpileModule(readFileSync(new URL('../app/api/catalog/lookup/ai-enrichment.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(source, {
    exports: module.exports, AbortSignal, URL, console,
    process: { env: { OPENROUTER_API_KEY: 'test-only' } },
    require: (name: string) => name === './metadata.ts' ? metadata : name.endsWith('catalog-title') ? titles : {},
    fetch: async (_url: string, options: { body: string }) => {
      sent = JSON.parse(options.body);
      return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify(rawLuna) } }] } }] }), { status: 200 });
    },
  });
  const choices = { titles: ['Haikyu!! 3: Go, Team Karasuno!'], authors: ['Haruichi Furudate'], series: [] };
  const suggestion = await module.exports.openRouter(form, choices, true);
  assert.equal(sent.model, 'openai/gpt-6-luna');
  assert.ok(sent.tools[0].function.parameters.properties.display_volume);
  assert.ok(sent.tools[0].function.parameters.properties.book_type);
  assert.equal(suggestion?.display_author, 'Haruichi Furudate');
  const uncertain = { ...form };
  module.exports.applyAiSuggestions(uncertain, { ...suggestion, confidence: 'low' }, { ...choices, authors: [] });
  assert.equal(uncertain.author, '');
  const changed: string[] = module.exports.applyAiSuggestions(form, suggestion, choices);
  assert.equal(form.author, 'Haruichi Furudate');
  assert.equal(form.series_name, 'Haikyu!!');
  assert.equal(form.volume_number, '3');
  assert.equal(form.genres, 'Sports, Comedy, Drama');
  assert.ok(changed.includes('author'));
  assert.ok(changed.includes('genres'));
  const populated = { ...form, genres: 'Action, franchise:invalid' };
  module.exports.applyAiSuggestions(populated, { ...suggestion, genres: 'fantasy, drama, FANTASY', confidence: 'high' }, choices);
  assert.equal(populated.genres, 'Fantasy, Drama');
});
