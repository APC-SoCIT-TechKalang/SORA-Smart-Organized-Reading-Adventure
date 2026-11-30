import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { groupCatalog } from '../apps/bonbon-ui-user/src/lib/catalog-series.ts';
import { catalogCreatorIdentity } from '../shared/catalog-creators.ts';
const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.SORA_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`create schema sora_v2;
    create function sora_v2.is_librarian() returns boolean language sql as $$select true$$;
    create function sora_v2.standard_catalog_title(text,text,integer,text) returns text language sql as $$select $1$$;
    create table sora_v2.authors(author_id int primary key,author_firstname text,author_lastname text);
    create table sora_v2.books(book_id int primary key,title varchar,series_name text,volume_number int,
      book_type text,author_id int,archived_at timestamptz,coverimage_url text,book_genre text,isbn text,original_title text,romanized_title text,age_rating int);
    create table sora_v2.book_copies(copy_id int primary key,book_id int,barcode text,copy_number int,copy_status text,shelf_location text,condition_notes text);
    insert into sora_v2.authors values(1,'Writer','Name'),(2,'Writer Name,','Artist Name'),(3,'Unrelated','Creator');`);
  const volumes = Array.from({ length: 5 }, (_, i) => ({ id: String(i+1), title: `Example, Volume ${i+1}`,
    seriesName: 'Example', volume: i+1, author: i ? 'Writer Name, Artist Name' : 'Writer Name',
    copies: i ? 1 : 3, bookType: 'Manga', genre: 'Action', rating: 0 }));
  for (const volume of volumes) {
    await db.query(`insert into sora_v2.books(book_id,title,series_name,volume_number,author_id,book_type) values($1,$2,$3,$4,$5,$6)`,
      [Number(volume.id),volume.title,volume.seriesName,volume.volume,volume.id==='1'?1:2,volume.bookType]);
    for (let i=0;i<volume.copies;i++) await db.query(`insert into sora_v2.book_copies values($1,$2,$3,$4,'In-Shelf','Shelf A1',null)`,[Number(volume.id)*10+i,Number(volume.id),`copy-${volume.id}-${i}`,i+1]);
  }
  await db.exec(fs.readFileSync('supabase/replacement/045_admin_verified_series_grouping.sql','utf8'));
  const page = async () => (await db.query(`select sora_v2.admin_catalogue_page('catalog') as result`)).rows[0].result;
  let admin = await page(); const [reader] = groupCatalog(volumes);
  assert.equal(admin.count,1);
  assert.equal(admin.rows[0].volumes,reader.distinctVolumes);
  assert.equal(admin.rows[0].copies,reader.copies);
  assert.equal(admin.rows[0].statuses['In-Shelf'],7);
  await db.exec(`insert into sora_v2.books(book_id,title,series_name,volume_number,author_id,book_type) values
    (6,'Example Volume 1 alternate','Example',1,2,'Manga'),
    (7,'Example Volume 1 novel','Example',1,1,'Light Novel'),
    (8,'Example Volume 6',null,6,3,'Manga');`);
  admin = await page(); assert.equal(admin.count,3);
  assert.equal(admin.rows.find(row=>row.copies===7).volumes,5);
  await db.exec(`update sora_v2.books set archived_at=now() where book_id=5`);
  assert.equal((await page()).rows.find(row=>row.copies===6).volumes,4);
  await db.exec(`update sora_v2.books set archived_at=null where book_id=5`);
  assert.equal((await page()).rows.find(row=>row.copies===7).volumes,5);
  // Reproduce a restored legacy edition with no series assignment and only production credits.
  const credits='Person One (Translator), Person Two (Letterer)';
  await db.query(`insert into sora_v2.authors values(4,$1,'')`,[credits]);
  await db.exec(`update sora_v2.books set series_name=null,author_id=4,isbn='original-isbn' where book_id=1;
    create table sora_v2.sessions(session_id int primary key,copy_id int references sora_v2.book_copies);
    create table sora_v2.session_activity_logs(log_id int primary key,book_id int references sora_v2.books,copy_id int references sora_v2.book_copies);
    insert into sora_v2.sessions values(1,10);
    insert into sora_v2.session_activity_logs values(1,1,10);`);
  assert.equal((await page()).count,4,'045 alone separates the production-credit edition');
  const snapshot=async()=>JSON.stringify(await Promise.all(['books','book_copies','sessions','session_activity_logs'].map(name=>db.query(`select * from sora_v2.${name} order by 1`))));
  const before=await snapshot();
  for(let i=0;i<2;i++)await db.exec(fs.readFileSync('supabase/replacement/046_restored_edition_series_grouping.sql','utf8'));
  assert.equal(await snapshot(),before,'migration leaves catalog, physical identities and history intact');
  const restoredReader=groupCatalog(volumes.map((item,index)=>index?item:{...item,seriesName:null,author:credits}))[0];
  admin=await page();
  assert.equal(admin.count,3);
  let corrected=admin.rows.find(row=>row.copies===7);
  assert.equal(corrected.title,'Example');
  assert.equal(corrected.author,'Writer Name, Artist Name');
  assert.equal(corrected.volumes,restoredReader.distinctVolumes);
  assert.equal(corrected.copies,restoredReader.copies);
  for(const author of [credits,'Story Creator, Person One (Translator)','Other Creator & Person One (Translator)','Other Creator and Person One (Translator)','Person One (Unknown Role)','',',']){
    assert.equal((await db.query(`select sora_v2.catalog_creator_identity($1) as identity`,[author])).rows[0].identity,catalogCreatorIdentity(author));
  }
  await db.exec(`update sora_v2.books set archived_at=now() where book_id=1`);
  assert.equal((await page()).rows.find(row=>row.title==='Example').copies,4);
  await db.exec(`update sora_v2.books set archived_at=null where book_id=1`);
  corrected=(await page()).rows.find(row=>row.title==='Example');
  assert.equal(corrected.volumes,5);
  assert.equal(corrected.copies,7);
  assert.equal(await snapshot(),before);
  await db.exec(fs.readFileSync('supabase/replacement/047_catalog_names_and_aliases.sql','utf8'));
  const migrated = JSON.parse(await snapshot());
  for(const result of migrated) {
    result.fields = result.fields.filter(field=>field.name!=='alternative_titles');
    for(const row of result.rows) {
      if ('alternative_titles' in row) assert.deepEqual(row.alternative_titles,[]);
      delete row.alternative_titles;
    }
  }
  assert.deepEqual(migrated,JSON.parse(before));
  assert.equal((await page()).rows.find(row=>row.title==='Example').copies,7);
  await db.exec("alter table sora_v2.authors alter column author_id add generated by default as identity (start with 100); alter table sora_v2.books alter column book_id add generated by default as identity (start with 100)");
  const created=(await db.query("select sora_v2.admin_create_book('Standalone novel','Penname',null,'Light Novel',13,'Fantasy','9781642751376') as id")).rows[0].id;
  const creator=(await db.query("select author_firstname,author_lastname from sora_v2.authors join sora_v2.books using(author_id) where book_id=$1",[created])).rows[0];
  assert.deepEqual(creator,{author_firstname:'Penname',author_lastname:''});
  await db.query("update sora_v2.books set alternative_titles=sora_v2.normalize_alternative_titles($1) where book_id=$2",['EX-NOVEL-047; ex-novel-047; Japanese Alias; Romanized Alias',created]);
  for(const alias of ['EX-NOVEL-047','Japanese Alias','Romanized Alias']){
    const result=(await db.query("select sora_v2.admin_catalogue_page('catalog',$1) as result",[alias])).rows[0].result;
    assert.equal(result.count,1);
    assert.equal(result.rows[0].title,'Standalone novel');
  }
  assert.deepEqual((await db.query("select alternative_titles from sora_v2.books where book_id=$1",[created])).rows[0].alternative_titles,['EX-NOVEL-047','Japanese Alias','Romanized Alias']);
  console.log('PASS: single credited name and Admin alternate-title search using migration 047');
  await db.exec(`create or replace function sora_v2.is_librarian() returns boolean language sql as $$select false$$`);
  assert.equal((await db.query('select * from sora_v2.admin_catalogue_members')).rows.length,0);
  await assert.rejects(page,/Librarian access required/);
  console.log('PASS: Reader/Admin grouping parity, mixed creators, five volumes/seven copies, editions, adaptations, unrelated creators, archive/restore');
  console.log('PASS: restored production credits, primary author display, repeatable migration, authorization, unchanged ISBN/copies/history');
} finally { await db.close(); }
