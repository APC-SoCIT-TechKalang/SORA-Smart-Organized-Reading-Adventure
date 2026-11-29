// Isolated PostgreSQL verification; never connects to Supabase.
// npm install --prefix work/account-validation --no-save @electric-sql/pglite
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '../work/account-validation/node_modules/@electric-sql/pglite/dist/index.js';

const db = new PGlite();
const reader = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const sqlFile = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const scalar = async sql => Object.values((await db.query(sql)).rows[0])[0];
try {
  await db.exec('create role anon; create role authenticated;');
  await db.exec(sqlFile('../supabase/replacement/001_schema.sql'));
  await db.exec(`
    create function sora_v2.current_user_id() returns uuid language sql as $$ select '${reader}'::uuid $$;
    create function sora_v2.is_librarian() returns boolean language sql as $$ select coalesce(current_setting('test.staff', true), 'no') = 'yes' $$;
    grant usage on schema sora_v2 to authenticated;
    grant select on sora_v2.users to authenticated;
    grant update (first_name, middle_name, last_name, birthdate, mobile_number) on sora_v2.users to authenticated;
    create policy own_read on sora_v2.users for select to authenticated using (id = sora_v2.current_user_id());
    create policy own_update on sora_v2.users for update to authenticated using (id = sora_v2.current_user_id() and is_active) with check (id = sora_v2.current_user_id() and is_active);
    insert into sora_v2.users(id,first_name,last_name,username,birthdate,user_role,mobile_number,membership_type,membership_rank,membership_status,remaining_minutes,membership_started_at,membership_expires_at)
      values ('${reader}','Original','Reader','reader','2000-01-01','Reader','1','Wanderer','Novice Reader','ACTIVE',90,'2026-01-01','2030-01-01'),
             ('${other}','Other','Reader','taken','2001-01-01','Reader','2','Guild Member','Novice Reader','ACTIVE',10,'2026-01-01','2030-01-01');
  `);
  await db.exec(sqlFile('../supabase/replacement/024_admin_update_reader_profile.sql'));
  await db.exec(sqlFile('../supabase/replacement/041_username_and_admin_membership.sql'));
  await db.exec('set role authenticated;');
  await db.exec(`update sora_v2.users set username = 'new-reader' where id = '${reader}';`);
  assert.equal(await scalar(`select username from sora_v2.users where id = '${reader}'`), 'new-reader');
  for (const update of ["first_name='Changed'", "last_name='Changed'", "birthdate='2005-01-01'", "mobile_number='999'", "membership_type='Guild Adventurer'", "remaining_minutes=999"]) {
    await assert.rejects(db.exec(`update sora_v2.users set ${update} where id='${reader}'`), /permission denied/);
  }
  await db.exec(`update sora_v2.users set username='stolen' where id='${other}'`);
  await assert.rejects(db.exec(`update sora_v2.users set username='taken' where id='${reader}'`), /unique constraint/);
  await assert.rejects(db.exec(`update sora_v2.users set username='   ' where id='${reader}'`), /check constraint/);
  await assert.rejects(db.query(`select sora_v2.admin_update_reader_profile('${reader}','Changed','Reader','2000-01-01','Guild Adventurer')`), /Librarian access required/);
  await db.exec("set test.staff = 'yes';");
  // Every source/destination pair, including downgrades and unchanged tiers.
  const tiers = ['Wanderer', 'Guild Member', 'Guild Adventurer'];
  for (const source of tiers) for (const target of tiers) {
    await db.query(`select sora_v2.admin_update_reader_profile('${reader}','Edited','Reader','2000-01-01',$1)`, [source]);
    await db.query(`select sora_v2.admin_update_reader_profile('${reader}','Edited','Reader','2000-01-01',$1)`, [target]);
    const row = (await db.query(`select * from sora_v2.users where id='${reader}'`)).rows[0];
    assert.equal(row.membership_type, target);
    assert.equal(row.first_name, 'Edited');
    assert.equal(row.username, 'new-reader');
    assert.equal(row.remaining_minutes, 90);
    assert.equal(row.membership_status, 'ACTIVE');
    assert.equal(row.membership_rank, 'Novice Reader');
    assert.equal(new Date(row.membership_expires_at).toISOString(), '2030-01-01T00:00:00.000Z');
  }
  await assert.rejects(db.query(`select sora_v2.admin_update_reader_profile('${reader}','Bad','Reader','2000-01-01','Invalid')`), /Invalid membership type/);
  assert.equal(await scalar(`select first_name from sora_v2.users where id='${reader}'`), 'Edited');
  await db.query(`select sora_v2.admin_update_reader_profile('${reader}','Edited','Reader','2000-01-01')`);
  assert.equal(await scalar(`select membership_type from sora_v2.users where id='${reader}'`), 'Guild Adventurer');
  await db.exec('reset role;');
  assert.equal(await scalar(`select username from sora_v2.users where id='${other}'`), 'taken');
  console.log('PASS: username-only permissions, cross-reader protection, uniqueness, blank rejection, librarian authorization, all membership transitions, and preserved balances/status/rank/expiry.');
} finally { await db.close(); }
