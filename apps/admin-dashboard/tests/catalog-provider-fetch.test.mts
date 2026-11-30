import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogProviderFetch } from '../lib/catalog-provider-fetch.ts';

test('provider requests deduplicate, cache successful responses, and cool down 429s', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{"title":"Exact edition"}', { status: 200 }); };
  try {
    const [first, second] = await Promise.all([catalogProviderFetch('https://cache-test.invalid/isbn/1'), catalogProviderFetch('https://cache-test.invalid/isbn/1')]);
    assert.equal(calls, 1);
    assert.deepEqual(await first.json(), await second.json());
    await catalogProviderFetch('https://cache-test.invalid/isbn/1');
    assert.equal(calls, 1);
    globalThis.fetch = async () => { calls++; return new Response(null, { status: 429, headers: { 'retry-after': '60' } }); };
    assert.equal((await catalogProviderFetch('https://throttled-test.invalid/isbn/2')).status, 429);
    const blocked = await catalogProviderFetch('https://throttled-test.invalid/isbn/3');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('Retry-After')) >= 59);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});

test('short 429s are retried once per shared request and other providers proceed independently', async () => {
  const original = globalThis.fetch;
  const throttled = 'https://retry-test.invalid/books/1';
  let attempts = 0;
  globalThis.fetch = async input => {
    if (String(input) !== throttled) return new Response('fallback', { status: 200 });
    return ++attempts === 1
      ? new Response(null, { status: 429, headers: { 'retry-after': '0' } })
      : new Response('recovered', { status: 200 });
  };
  try {
    const first = catalogProviderFetch(throttled);
    const duplicate = catalogProviderFetch(throttled);
    assert.equal(await (await catalogProviderFetch('https://fallback-test.invalid/books/1')).text(), 'fallback');
    assert.deepEqual(await Promise.all([first, duplicate].map(async result => (await result).text())), ['recovered', 'recovered']);
    assert.equal(attempts, 2);
  } finally { globalThis.fetch = original; }
});
