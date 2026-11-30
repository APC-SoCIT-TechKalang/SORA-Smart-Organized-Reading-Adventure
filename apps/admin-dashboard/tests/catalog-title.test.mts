import test from 'node:test';
import assert from 'node:assert/strict';
import {standardCatalogTitle,updateCatalogIdentity} from '../lib/catalog-title.ts';
import {parseEditionTitle,emptyBookMetadata,toFormMetadata} from '../app/api/catalog/lookup/metadata.ts';
import { cleanSeriesName, synopsisNeedsEnglish } from '../../../shared/catalog-identity.ts';

test('repeated provider volume labels normalize once without damaging numbered series', () => {
  for (const title of ['One Piece Vol., Vol. 3','One Piece, Vol. 3, Vol. 3','One Piece Volume, Volume 3']) {
    const parts = parseEditionTitle(title);
    assert.equal(parts.series, 'One Piece'); assert.equal(parts.volume, '3');
    const display = standardCatalogTitle(title, parts.series, parts.volume, 'Manga');
    assert.equal(display, 'One Piece, Vol. 3');
    assert.equal(standardCatalogTitle(display, parts.series, parts.volume, 'Manga'), display);
  }
  for (const name of ['Kaiju No. 8','86—EIGHTY-SIX','20th Century Boys']) assert.equal(cleanSeriesName(name),name);
  assert.equal(synopsisNeedsEnglish('魔法の物語'),true);
  assert.equal(synopsisNeedsEnglish('A story about friendship.'),false);
});

test('edition formatting is deterministic and idempotent across manga series',()=>{
  for(const series of ['Fairy Tail','Black Clover','Naruto','One Piece','Sakamoto Days','Kaiju No. 8']) {
    const title=standardCatalogTitle(`${series} Vol. 08`,series,'08','Manga');
    assert.equal(title,`${series}, Vol. 8`);
    assert.equal(standardCatalogTitle(title,series,8,'Manga'),title);
    const metadata={...emptyBookMetadata('9781646516544'),title,series,volume:'8',bookType:'Manga'};
    assert.equal(toFormMetadata(metadata).title,title);
  }
});
test('special editions, missing volumes and unresolved English identities remain reviewable',()=>{
  for(const title of ['Manga Omnibus 1','Manga Deluxe Edition 1','Manga 3-in-1','Manga (Volumes 1-3)'])
    assert.equal(standardCatalogTitle(title,'Manga',1,'Manga'),title);
  assert.equal(standardCatalogTitle('Standalone','', '', 'Manga'),'Standalone');
  assert.equal(standardCatalogTitle('Demon Slayer: Stories of Water and Flame, Vol. 1','Demon Slayer',1,'Manga'),'Demon Slayer: Stories of Water and Flame, Vol. 1');
  assert.equal(standardCatalogTitle('架空物語 １','架空物語',1,'Manga'),'架空物語, Vol. 1');
  assert.equal(parseEditionTitle('Kaiju No. 8').volume,'');
  assert.equal(parseEditionTitle('Manga 2024').volume,'');
  assert.equal(parseEditionTitle('Manga Chapter 8').volume,'');
  assert.equal(parseEditionTitle('ナルト 第08巻').volume,'8');
});
test('series and volume changes regenerate titles while retaining manual overrides',()=>{
  const form={title:'Naruto, Volume 1',series_name:'Naruto',volume_number:'1',book_type:'Manga'};
  assert.equal(updateCatalogIdentity(form,'volume_number','2').title,'Naruto, Vol. 2');
  assert.equal(updateCatalogIdentity({...form,title:'My curated edition'},'volume_number','2').title,'My curated edition');
});
test('a numbered subtitle in an exact ISBN title yields a stable volume identity',()=>{
  for (const kind of ['Manga','Light Novel']) {
    const edition = parseEditionTitle('Moonlight Kitchen 4: A New Recipe');
    assert.equal(edition.series,'Moonlight Kitchen');
    assert.equal(edition.volume,'4');
    assert.equal(standardCatalogTitle('Moonlight Kitchen 4: A New Recipe',edition.series,edition.volume,kind),'Moonlight Kitchen, Vol. 4: A New Recipe');
  }
});
