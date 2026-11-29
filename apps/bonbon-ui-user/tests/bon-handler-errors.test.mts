import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../api/bon-chat.ts';

type Result = { status: number; body: Record<string, unknown> };

const catalog = [{
  book_id: 1,
  title: 'Blue Lock, Volume 1',
  author: 'Muneyuki Kaneshiro',
  volume_number: 1,
  description: 'A football competition built around rivalry.',
  book_genres: [{ genre: 'Sports' }],
  book_copies: [{ status: 'IN_SHELF' }],
}];

async function invoke(message: string, mode: 'timeout' | 'failure' | 'empty' | 'invalid-id' | 'weak' | 'guest-availability'): Promise<Result> {
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/rest/v1/books')) return new Response(JSON.stringify(catalog), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (!url.includes('openrouter.ai')) throw new Error(`Unexpected request: ${url}`);
    if (mode === 'timeout') throw new DOMException('Timed out', 'TimeoutError');
    if (mode === 'failure') return new Response('provider unavailable', { status: 503 });
    const recommendations = mode === 'invalid-id'
      ? [{ id: 'invented', reason: 'Not in the catalog', fit: 'strong', unmetRequirements: [] }]
      : mode === 'weak'
        ? [{ id: '1', reason: 'Only a loose match', fit: 'weak', unmetRequirements: [] }]
        : [];
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ message: 'No verified match.', navigateTo: 'catalog', recommendations }) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  let status = 200;
  let body: Record<string, unknown> = {};
  const response = {
    status(code: number) { status = code; return this; },
    json(value: unknown) { body = value as Record<string, unknown>; },
    setHeader() {},
  };
  await handler({ method: 'POST', headers: { 'x-forwarded-for': `test-${mode}` }, body: { message, context: { section: 'catalog' } } }, response);
  return { status, body };
}

test('BON error and strict-result paths fail honestly without fallback recommendations', async () => {
  const previousFetch = globalThis.fetch;
  const previous = {
    url: process.env.VITE_SUPABASE_URL,
    key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    schema: process.env.VITE_SORA_SCHEMA,
    openRouter: process.env.OPENROUTER_API_KEY,
  };
  process.env.VITE_SUPABASE_URL = 'https://example.invalid';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
  process.env.VITE_SORA_SCHEMA = 'public';
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  try {
    const timeout = await invoke('Recommend a quiet manga', 'timeout');
    assert.equal(timeout.status, 504);
    assert.equal(Array.isArray(timeout.body.recommendations), false);

    const failure = await invoke('Recommend an action manga', 'failure');
    assert.equal(failure.status, 502);
    assert.equal(Array.isArray(failure.body.recommendations), false);

    const guest = await invoke('Only show available manga', 'guest-availability');
    assert.equal(guest.status, 200);
    assert.match(String(guest.body.message), /sign in/i);
    assert.deepEqual(guest.body.recommendations, []);

    const empty = await invoke('Recommend a calm story without competition', 'empty');
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.recommendations, []);

    const invalid = await invoke('Recommend sports manga', 'invalid-id');
    assert.equal(invalid.status, 200);
    assert.deepEqual(invalid.body.recommendations, []);

    const weak = await invoke('Recommend a relaxing manga', 'weak');
    assert.equal(weak.status, 200);
    assert.deepEqual(weak.body.recommendations, []);
  } finally {
    globalThis.fetch = previousFetch;
    if (previous.url === undefined) delete process.env.VITE_SUPABASE_URL; else process.env.VITE_SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY; else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = previous.key;
    if (previous.schema === undefined) delete process.env.VITE_SORA_SCHEMA; else process.env.VITE_SORA_SCHEMA = previous.schema;
    if (previous.openRouter === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = previous.openRouter;
  }
});
