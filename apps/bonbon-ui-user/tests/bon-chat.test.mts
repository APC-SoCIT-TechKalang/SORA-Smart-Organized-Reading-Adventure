import assert from 'node:assert/strict';
import test from 'node:test';
import { detectIntent, loadVerifiedReading, parseBody, recommendationScore, validateRecommendations, wantsRecommendation } from '../api/bon-chat.ts';
import { updateRecommendationState } from '../src/lib/bon-recommendations.ts';

const catalog = [
  { id: 'blue-lock', title: 'Blue Lock 1', author: 'Muneyuki Kaneshiro', genre: 'Action, Drama, Sports', synopsis: 'A fierce football competition.', availableCopies: 1 },
];

test('preserves material and edition metadata without inventing missing volumes', () => {
  const parsed = parseBody({ message: 'Recommend a manga', context: { catalog: [{ ...catalog[0], bookType: 'Manga', seriesName: 'Blue Lock', originalTitle: 'ブルーロック', availableCopies: -1 }] } });
  assert.equal(parsed?.context.catalog?.[0].bookType, 'Manga');
  assert.equal(parsed?.context.catalog?.[0].seriesName, 'Blue Lock');
  assert.equal(parsed?.context.catalog?.[0].volume, null);
  assert.equal(parsed?.context.catalog?.[0].availableCopies, -1);
});

for (const phrase of ['May manga ba na nakakatawa pero maraming action?', 'Gusto ko ng light novel na maganda yung world-building.', 'Recommend books based on my reading history']) {
  test(`recognizes recommendation intent: ${phrase}`, () => assert.equal(detectIntent(phrase), 'BOOK'));
}

for (const phrase of [
  'how about some action type of book?',
  'can you recommen me an action genre book',
  'I mean action',
]) {
  test(`routes natural recommendation wording: ${phrase}`, () => {
    assert.equal(detectIntent(phrase), 'BOOK');
    const parsed = parseBody({ message: phrase, history: [], context: { section: 'catalog', catalog } });
    assert.ok(parsed);
    assert.equal(wantsRecommendation(parsed), true);
  });
}

test('uses recent book conversation to understand a short follow-up', () => {
  const parsed = parseBody({
    message: 'more intense please',
    history: [{ role: 'assistant', content: 'Which manga genre would you like?' }],
    context: { section: 'catalog', catalog },
  });
  assert.ok(parsed);
  assert.equal(parsed.intent, 'BOOK');
});

test('a relevant unavailable horror title can outrank an unrelated available title', () => {
  const horror = { id: 'jjk-0', title: 'Jujutsu Kaisen 0', author: 'Gege Akutami', genre: 'Horror, Supernatural', synopsis: 'A dark curse story with dangerous spirits.', availableCopies: 0 };
  const adventure = { id: 'one-piece', title: 'One Piece 1', author: 'Eiichiro Oda', genre: 'Adventure', synopsis: 'A bright pirate adventure.', availableCopies: 1 };
  assert.ok(recommendationScore(horror, 'Something darker', [], []) > recommendationScore(adventure, 'Something darker', [], []));
});

test('routes character-trait follow-ups to AI and retrieves synonym-rich catalog descriptions', () => {
  const followUp = parseBody({ message: 'He is lazy, though', history: [
    { role: 'user', content: 'Recommend a manga with an intelligent protagonist.' },
  ], context: { section: 'catalog' } });
  assert.ok(followUp);
  assert.equal(wantsRecommendation(followUp), true);
  const relaxedGenius = { id: 'genius', title: 'The Quiet Strategist', author: 'Writer', genre: 'Drama', themes: '', synopsis: 'A brilliant tactician who avoids effort and lets others handle the work.', availableCopies: 0 };
  const sports = { id: 'sports', title: 'Blue Lock', author: 'Writer', genre: 'Sports, Action', themes: '', synopsis: 'A football tournament about ambitious strikers and fierce competition.', availableCopies: 4 };
  assert.ok(recommendationScore(relaxedGenius, 'intelligent but lazy protagonist', [], []) > recommendationScore(sports, 'intelligent but lazy protagonist', [], []));
  const state = updateRecommendationState('Recommend a manga with an intelligent but lazy protagonist.');
  assert.ok(state.constraints.some((item) => item.key === 'clever-lead'));
  assert.ok(state.constraints.some((item) => item.key === 'lazy-lead'));
});

test('unauthenticated requests cannot use reader history', async () => {
  const reading = await loadVerifiedReading({ headers: {} }, catalog);
  assert.deepEqual(reading, { history: [], active: [] });
});

test('semantic validation excludes weak matches and failed explicit requirements', () => {
  const items = [
    { id: 'blue-lock', reason: 'Weak mood similarity', fit: 'weak' as const },
    { id: 'blue-lock', reason: 'Strong action but fails exclusion', fit: 'strong' as const, unmetRequirements: ['no competition'] },
  ];
  assert.deepEqual(validateRecommendations(items, catalog, 'A quiet story without competition'), []);
  assert.equal(validateRecommendations([{ id: 'blue-lock', reason: 'Competition and rivalry', fit: 'strong' }], catalog, 'Competition and rivalry').length, 1);
  assert.deepEqual(validateRecommendations([{ id: 'blue-lock', reason: 'Loose similarity' }], catalog, 'Recommend a book'), []);
});

test('filters invented IDs, unavailable strict matches, repeated series, and the referenced title', () => {
  const books = [{ ...catalog[0], seriesName: 'Blue Lock' }, { ...catalog[0], id: 'blue-lock-2', title: 'Blue Lock 2', seriesName: 'Blue Lock' }, { ...catalog[0], id: 'other', title: 'Other', seriesName: 'Other', availableCopies: 0 }];
  const items = books.map((book) => ({ id: book.id, reason: 'Match', fit: 'strong' as const })).concat({ id: 'invented', reason: 'Match', fit: 'strong' as const });
  assert.deepEqual(validateRecommendations(items, books, 'Recommend something',).map((item) => item.id), ['blue-lock', 'other']);
  assert.deepEqual(validateRecommendations(items, books, 'Only show available books').map((item) => item.id), ['blue-lock']);
  assert.deepEqual(validateRecommendations(items, books, 'What else is like Blue Lock?').map((item) => item.id), ['other']);
});

test('reader history comes from authenticated activity and verified catalog IDs', async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.VITE_SUPABASE_URL;
  const previousKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const previousSchema = process.env.VITE_SORA_SCHEMA;
  process.env.VITE_SUPABASE_URL = 'https://example.invalid';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
  process.env.VITE_SORA_SCHEMA = 'sora_v2';
  globalThis.fetch = async (input) => {
    const url = String(input);
    return new Response(JSON.stringify(url.includes('/auth/v1/user') ? { id: 'verified-reader' } : [
      { book_id: 'blue-lock', returned_at: '2026-01-01T00:00:00Z' },
      { book_id: 'invented-id', returned_at: '2026-01-01T00:00:00Z' },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const reading = await loadVerifiedReading({ headers: { authorization: 'Bearer test-token' } }, catalog);
    assert.deepEqual(reading.history, [{ title: 'Blue Lock 1', genre: 'Action, Drama, Sports' }]);
    assert.deepEqual(reading.active, []);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.VITE_SUPABASE_URL; else process.env.VITE_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY; else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = previousKey;
    if (previousSchema === undefined) delete process.env.VITE_SORA_SCHEMA; else process.env.VITE_SORA_SCHEMA = previousSchema;
  }
});

test('BON ranks short abbreviations and Japanese names from verified catalog aliases',()=>{
  const record={id:'1',title:'A Verified Work',author:'Penname',genre:'Fantasy',synopsis:'',availableCopies:1,alternativeTitles:['AW'],originalTitle:'\u7269\u8a9e'};
  const other={id:'2',title:'Awakened',author:'Other Creator',genre:'Fantasy',synopsis:'',availableCopies:1};
  for(const query of ['Do you have AW?','Do you have \u7269\u8a9e?']) assert.ok(recommendationScore(record,query,[],[]) > recommendationScore(other,query,[],[]));
});
