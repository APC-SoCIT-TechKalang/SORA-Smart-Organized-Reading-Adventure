import test from 'node:test';
import assert from 'node:assert/strict';
import { retryAfterMs, retryCatalogLookup, CatalogCooldownError, DeferredCatalogLookup } from '../lib/catalog-retry.ts';
import { catalogFailure } from '../app/api/catalog/lookup/metadata.ts';

test('cooldowns preserve seconds and HTTP dates, while malformed headers use the fallback', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(retryAfterMs('60', now), 60_000);
  assert.equal(retryAfterMs('Tue, 01 Dec 2026 00:00:45 GMT', now), 45_000);
  assert.equal(retryAfterMs('Mon, 30 Nov 2026 23:59:00 GMT', now), 0);
  for (const value of [null, '', 'invalid', '1.5', '-1']) assert.equal(retryAfterMs(value, now), undefined);
});

test('bulk lookup waits the entire provider cooldown before automatically resuming', async () => {
  let clock = 0;
  const calls: number[] = [], countdown: number[] = [];
  const response = await retryCatalogLookup(async () => {
    calls.push(clock);
    return calls.length === 1 ? new Response(null, { status: 429, headers: { 'Retry-After': '60' } }) : Response.json({ metadata: { author: 'Verified creator' } });
  }, { now: () => clock, sleep: async ms => { clock += ms; }, onCooldown: seconds => countdown.push(seconds) });
  assert.deepEqual(calls, [0, 60_000]);
  assert.equal(countdown[0], 60);
  assert.equal(countdown.at(-1), 0);
  assert.equal((await response.json()).metadata.author, 'Verified creator');
});

test('missing Retry-After uses a conservative wait instead of immediate retries', async () => {
  let clock = 0, calls = 0;
  const response = await retryCatalogLookup(async () => ++calls === 1 ? new Response(null, { status: 429 }) : new Response('recovered'), {
    now: () => clock, sleep: async ms => { clock += ms; },
  });
  assert.equal(clock, 30_000);
  assert.equal(await response.text(), 'recovered');
});

test('persistent rate limits stop after bounded attempts and preserve a resumable pause', async () => {
  let calls = 0, clock = 0;
  await assert.rejects(retryCatalogLookup(async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '30' } }); }, {
    now: () => clock, sleep: async ms => { clock += ms; },
  }), CatalogCooldownError);
  assert.equal(calls, 3);
  assert.equal(clock, 60_000);
  calls = 0;
  await assert.rejects(retryCatalogLookup(async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '3600' } }); }, {
    sleep: async () => { assert.fail('A long quota must pause, not hold the dialog for an hour.'); },
  }), error => error instanceof CatalogCooldownError && error.retrySeconds === 3600);
  assert.equal(calls, 1);
});

test('removal or unmount during cooldown cancels without another lookup', async () => {
  let clock = 0, calls = 0, active = true;
  await assert.rejects(retryCatalogLookup(async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': '60' } }); }, {
    now: () => clock, active: () => active, sleep: async ms => { clock += ms; active = false; },
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
  await assert.rejects(retryCatalogLookup(async () => { calls++; return new Response('must not request a removed pending row'); }, {
    active: () => false,
  }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('authentication errors and genuine no-match responses are not cooldown retries', async () => {
  for (const status of [401, 403, 404]) {
    let calls = 0;
    assert.equal((await retryCatalogLookup(async () => { calls++; return new Response(null, { status }); })).status, status);
    assert.equal(calls, 1);
  }
});

test('lookup preserves the longest unavailable-provider wait and keeps usable fallback data', () => {
  const attempts = [{ status: 429, failed: true, retrySeconds: 90 }, { status: 429, failed: true, retrySeconds: 30 }];
  assert.equal(catalogFailure(attempts, 0)?.retryAfterSeconds, 90);
  assert.equal(catalogFailure(attempts, 1), null);
});

test('a provider-limited ISBN can wait behind an unrelated lookup with usable metadata', async () => {
  let clock = 0;
  const timing = { now: () => clock, sleep: async (ms: number) => { clock += ms; } };
  let until = 0;
  await assert.rejects(retryCatalogLookup(async () => new Response(null, {
    status: 429, headers: { 'Retry-After': '5', 'X-Catalog-Cooldown': 'provider' },
  }), { ...timing, deferProvider: true }), error => {
    if (!(error instanceof DeferredCatalogLookup)) return false;
    until = error.until;
    return true;
  });
  assert.equal(clock, 0);
  assert.equal((await retryCatalogLookup(async () => new Response('publisher match'), timing)).ok, true);
  await retryCatalogLookup(async () => {
    assert.equal(clock, 5000);
    return new Response('recovered');
  }, { ...timing, waitUntil: until });
});
