import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticatedJsonRequest, createStaffTokenProvider, StaffSignInRequiredError, temporaryAuthFailure } from '../lib/authenticated-request.ts';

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

test('parallel and late 401 responses share one refresh', async () => {
  let current = 'old', refreshes = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const token = createStaffTokenProvider({
    getSession: async () => ({ data: { session: { access_token: current } }, error: null }),
    refreshSession: async () => {
      refreshes++; await gate; current = 'fresh';
      return { data: { session: { access_token: current } }, error: null };
    },
  });
  const first = token(true, 'old'), second = token(true, 'old');
  await new Promise(resolve => setImmediate(resolve));
  release();
  assert.deepEqual(await Promise.all([first, second]), ['fresh','fresh']);
  assert.equal(await token(true, 'old'), 'fresh');
  assert.equal(refreshes, 1);
});

test('temporary auth failures do not claim the staff session expired', async () => {
  for (const status of [0,429,500,503]) {
    assert.equal(temporaryAuthFailure({status}), true);
    const token = createStaffTokenProvider({
      getSession: async () => ({data:{session:{access_token:'old'}},error:null}),
      refreshSession: async () => ({data:{session:null},error:{status}}),
    });
    await assert.rejects(token(true,'old'), error => error instanceof Error && !(error instanceof StaffSignInRequiredError) && /temporarily unavailable/.test(error.message));
  }
  assert.equal(temporaryAuthFailure({status:401}),false);
});

test('a revoked refresh token requires sign-in and never makes a catalog request', async () => {
  let calls=0;
  const token=createStaffTokenProvider({
    getSession:async()=>({data:{session:null},error:{status:400,code:'refresh_token_not_found'}}),
    refreshSession:async()=>{throw new Error('Must not refresh again');},
  });
  await assert.rejects(authenticatedJsonRequest('/lookup',{},token,async()=>{calls++;return new Response();}),StaffSignInRequiredError);
  assert.equal(calls,0);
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
