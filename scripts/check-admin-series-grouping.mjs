import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { groupCatalog } from '../apps/bonbon-ui-user/src/lib/catalog-series.ts';
const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.SORA_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`create schema sora_v2;
    create function sora_v2.is_librarian() returns boolean language sql as $$select true$$;
    create function sora_v2.standard_catalog_title(text,text,integer,text) returns text language sql as $$select $1$$;
    create table sora_v2.authors(author_id int primary key,author_firstname text,author_lastname text);
    create table sora_v2.books(book_id int primary key,title varchar,series_name text,volume_number int,
      book_type text,author_id int,archived_at timestamptz,coverimage_url text,book_genre text,isbn text,original_title text,romanized_title text);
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
  console.log('PASS: Reader/Admin grouping parity, mixed creators, five volumes/seven copies, editions, adaptations, unrelated creators, archive/restore');
} finally { await db.close(); }
