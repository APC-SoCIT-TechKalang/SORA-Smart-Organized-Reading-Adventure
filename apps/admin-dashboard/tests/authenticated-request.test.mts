import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticatedJsonRequest } from '../lib/authenticated-request.ts';

test('staff requests refresh once after 401 and use the new token', async () => {
  const tokens: boolean[] = [], headers: string[] = [];
  const response = await authenticatedJsonRequest('/lookup', { isbn: 'test' }, async refresh => {
    tokens.push(refresh); return refresh ? 'fresh' : 'old';
  }, async (_url, init) => {
    headers.push((init?.headers as Record<string,string>).Authorization);
    return new Response(null, { status: headers.length === 1 ? 401 : 200 });
  });
  assert.equal(response.status,200);
  assert.deepEqual(tokens,[false,true]);
  assert.deepEqual(headers,['Bearer old','Bearer fresh']);
});

test('staff retries remain bounded and never retry role denial', async () => {
  for (const status of [401,403,503]) {
    let calls = 0;
    const result = await authenticatedJsonRequest('/lookup', {}, async () => 'token', async () => {
      calls++; return new Response(null,{status});
    });
    assert.equal(result.status,status);
    assert.equal(calls,status === 401 ? 2 : 1);
  }
});
