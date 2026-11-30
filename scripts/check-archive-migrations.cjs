// Run with SORA_PGLITE_MODULE pointing to an isolated @electric-sql/pglite install.
const { PGlite } = require(process.env.SORA_PGLITE_MODULE || '@electric-sql/pglite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema sora_v2;
    create function sora_v2.is_librarian() returns boolean language sql as
      $$select current_setting('test.librarian',true)='on'$$;
    create table sora_v2.books(book_id integer primary key, archived_at timestamptz,
      series_name text,age_rating integer,book_description text,book_genre text,demographic text,
      themes text,publisher text,imprint text,book_type text,volume_number integer,isbn text);
    create table sora_v2.book_copies(copy_id integer primary key,book_id integer references sora_v2.books,
      copy_status text,barcode text);
    create table sora_v2.sessions(session_id integer primary key,copy_id integer references sora_v2.book_copies,session_status text);
    insert into sora_v2.books(book_id,volume_number,isbn) values(1,1,'isbn-one'),(2,2,'isbn-two');
    insert into sora_v2.book_copies values(1,1,'In-Shelf','copy-one'),(2,2,'With Reader','copy-two');
    insert into sora_v2.sessions values(1,2,'READING');`);
  for (const file of ['043_bulk_book_archival.sql','044_bulk_edit_series.sql'])
    await db.exec(fs.readFileSync(`supabase/replacement/${file}`, 'utf8'));
  async function rejects(sql) { await assert.rejects(() => db.exec(sql)); }
  await rejects(`select sora_v2.admin_set_book_archived(array[1],true)`);
  await db.exec(`set test.librarian='on'`);
  await rejects(`select sora_v2.admin_set_book_archived(array[1,2],true)`);
  assert.equal((await db.query('select count(*)::int n from sora_v2.books where archived_at is not null')).rows[0].n,0);
  await db.exec(`select sora_v2.admin_set_book_archived(array[1],true)`);
  await rejects(`update sora_v2.book_copies set copy_status='With Reader' where copy_id=1`);
  assert.equal((await db.query('select available_count::int n from sora_v2.public_catalog_availability(array[1])')).rows[0].n,0);
  await db.exec(`select sora_v2.admin_set_book_archived(array[1],false);
    select sora_v2.admin_bulk_edit_catalog(array[1,2],'{"series_name":"Shared series"}');`);
  assert.deepEqual((await db.query('select volume_number,isbn from sora_v2.books order by book_id')).rows,
    [{volume_number:1,isbn:'isbn-one'},{volume_number:2,isbn:'isbn-two'}]);
  assert.equal((await db.query('select count(*)::int n from sora_v2.book_copies')).rows[0].n,2);
  assert.equal((await db.query('select count(*)::int n from sora_v2.sessions')).rows[0].n,1);
  await rejects(`select sora_v2.admin_bulk_edit_catalog(array[1],'{"isbn":"overwrite"}')`);
  await db.exec(`update sora_v2.book_copies set copy_status='In-Shelf' where copy_id=2`);
  await rejects(`select sora_v2.admin_set_book_archived(array[2],true)`);
  await db.close();
  console.log('PASS: authorization, atomic rejection, session guard, archive/restore, checkout, availability, bulk field preservation, history retention');
})().catch(error => { console.error(error.message); process.exitCode=1; });
