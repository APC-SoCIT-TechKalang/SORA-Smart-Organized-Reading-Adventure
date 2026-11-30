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
    assert.equal((await catalogProviderFetch('https://throttled-test.invalid/isbn/3')).status, 429);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});
