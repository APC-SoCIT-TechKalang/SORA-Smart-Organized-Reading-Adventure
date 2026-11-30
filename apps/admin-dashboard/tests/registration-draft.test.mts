import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyBulkRow } from '../components/admin/book-batch.ts';
import { encodeRegistrationDraft, decodeRegistrationDraft } from '../lib/registration-draft.ts';

test('draft keeps failed and pending ISBNs, corrected metadata, copies and idempotency IDs', () => {
  const rows=[{...emptyBulkRow(),isbn:'9781974709939',quantity:3,title:'Edited title',reviewed:true,existingBookId:7},
    {...emptyBulkRow(),isbn:'9781974709946',quantity:1}];
  const requestIds=['11111111-1111-4111-8111-111111111111'];
  assert.deepEqual(decodeRegistrationDraft(encodeRegistrationDraft({rows,requestIds},1000),1001),{rows,requestIds});
});

test('draft rejects expired or corrupt data and discards non-catalog properties', () => {
  assert.equal(decodeRegistrationDraft('{bad'),null);
  const raw=encodeRegistrationDraft({rows:[emptyBulkRow()],requestIds:[]},1);
  assert.equal(decodeRegistrationDraft(raw,86400002),null);
  const value=JSON.parse(raw);value.rows[0].access_token='do not retain';value.rows[0].user_email='do not retain';
  assert.equal('access_token' in decodeRegistrationDraft(JSON.stringify(value),2)!.rows[0],false);
  assert.equal('user_email' in decodeRegistrationDraft(JSON.stringify(value),2)!.rows[0],false);
  value.rows[0].quantity=-1;
  assert.equal(decodeRegistrationDraft(JSON.stringify(value),2),null);
});
