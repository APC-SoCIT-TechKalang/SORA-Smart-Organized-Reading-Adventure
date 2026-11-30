import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCatalog, matchesCatalogGroup } from '../src/lib/catalog-series.ts';

const book = (id: string, title: string, volume: number, seriesName: string | null = null) => ({
  id, title, volume, seriesName, bookType: 'Manga', author: 'Hiro Mashima', genre: 'Fantasy',
  copies: 1, rating: 0, rarity: 3 as const, chapters: 0, synopsis: '', plate: [title],
  plateColor: '#59351e', plateInk: '#fff9ef',
});

test('archived editions leave the active catalog and restore without losing identity', () => {
  const active = book('1', 'Sample Volume 1', 1, 'Sample');
  const archived = { ...book('2', 'Sample Volume 2', 2, 'Sample'), archivedAt: '2026-11-30T00:00:00Z' };
  assert.equal(groupCatalog([active, archived])[0].copies, 1);
  const restored = groupCatalog([active, { ...archived, archivedAt: null }]);
  assert.equal(restored[0].distinctVolumes, 2);
  assert.deepEqual(restored[0].volumes.map(item => item.id), ['1', '2']);
});

test('all books mode preserves edition records without multiplying physical copies', () => {
  const first = { ...book('1', 'Sample Volume 1', 1, 'Sample'), copies: 5 };
  const second = { ...book('2', 'Sample Volume 1', 1, 'Sample'), isbn: 'another-edition' };
  const hidden = { ...book('3', 'Sample Volume 2', 2, 'Sample'), archivedAt: '2026-11-30' };
  const entries = groupCatalog([first, second, hidden], 'books');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map(entry => entry.cover.id), ['1', '2']);
  assert.equal(entries[0].copies, 5);
  assert.ok(entries.every(entry => entry.volumes.length === 1));
});

test('groups distinct volumes numerically and keeps standalone books separate', () => {
  const groups = groupCatalog([
    book('10', 'Fairy Tail, Volume 10', 10, 'Fairy Tail'),
    book('1', 'Fairy Tail, Volume 1', 1, 'Fairy Tail'),
    book('2', 'Fairy Tail, Volume 2', 2, 'Fairy Tail'),
    book('20', 'The Solo Story', 0),
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].title, 'Fairy Tail');
  assert.deepEqual(groups[0].volumes.map(item => item.id), ['1', '2', '10']);
  assert.equal(groups[1].title, 'The Solo Story');
  assert.equal(groups[0].copies, 3);
  assert.equal(matchesCatalogGroup(groups[0], 'Fairy Tail volume 2'), true);
});

test('does not combine different authors or duplicate volume editions', () => {
  const differentAuthor = { ...book('3', 'Fairy Tail, Volume 3', 3, 'Fairy Tail'), author: 'Another Author' };
  const groups = groupCatalog([book('1', 'Fairy Tail, Volume 1', 1), book('2', 'Fairy Tail, Volume 1', 1), differentAuthor]);
  assert.equal(groups.length, 3);
});

test('uses numbered titles when a volume number is absent from the record', () => {
  const groups = groupCatalog([
    book('12', 'Spy x Family, Vol. 12', 0),
    book('2', 'Spy x Family, Vol. 2', 0),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].volumes.map(item => item.id), ['2', '12']);
  assert.equal(matchesCatalogGroup(groups[0], 'Vol. 12'), true);
});

test('counts editions once as a volume while retaining their available copies', () => {
  const groups = groupCatalog([
    book('a', 'Fairy Tail, Volume 1', 1, 'Fairy Tail'),
    { ...book('b', 'Fairy Tail, Volume 1', 1, 'Fairy Tail'), isbn: 'different-edition', copies: 2 },
    book('c', 'Fairy Tail, Volume 2', 2, 'Fairy Tail'),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].distinctVolumes, 2);
  assert.equal(groups[0].copies, 4);
  assert.deepEqual(groups[0].volumes.map(item => item.id), ['a', 'b', 'c']);
});

test('groups verified series punctuation variants and leaves unrelated creators separate', () => {
  const groups = groupCatalog([
    book('1', 'The Quest, Volume 1', 1, 'The Quest: Origins'),
    book('2', 'The Quest, Volume 2', 2, 'The Quest - Origins'),
    { ...book('3', 'The Quest, Volume 3', 3), author: 'Other Creator' },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].distinctVolumes, 2);
  assert.deepEqual(groups[0].volumes.map(item => item.id), ['1', '2']);
});

test('explicit series metadata keeps volumes together despite inconsistent creator imports', () => {
  const groups = groupCatalog([
    book('1', 'Fairy Tail, Volume 1', 1, 'Fairy Tail'),
    { ...book('2', 'Fairy Tail, Volume 2', 2, 'Fairy Tail'), author: 'Translator Name' },
    book('3', 'Fairy Tail, Volume 3', 3, 'Fairy Tail'),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].distinctVolumes, 3);
});

test('browse keeps unavailable and unknown stock discoverable while grouping series', () => {
  const library = [
    { ...book('1', 'Fairy Tail, Volume 1', 1, 'Fairy Tail'), copies: 0, coverImage: 'unavailable.jpg' },
    { ...book('2', 'Fairy Tail, Volume 2', 2, 'Fairy Tail'), copies: 1, coverImage: 'available.jpg' },
    { ...book('3', 'Fairy Tail, Volume 3', 3, 'Fairy Tail'), copies: 2 },
    { ...book('4', 'All copies with readers', 0), copies: 0 },
    { ...book('5', 'Return cart only', 0), copies: 0 },
    { ...book('6', 'Unknown availability', 0), copies: -1 },
  ];
  const groups = groupCatalog(library);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups[0].volumes.map(volume => volume.id), ['1', '2', '3']);
  assert.equal(groups[0].cover.id, '1');
  assert.equal(groups[0].copies, 3);
  assert.equal(matchesCatalogGroup(groups[0], 'Volume 1'), true);
  assert.equal(groups.find(group => group.title === 'Unknown availability')?.copies, -1);
});

test('browse retains a title when its last copy leaves the shelf', () => {
  const original = book('1', 'Solo Story', 0);
  assert.equal(groupCatalog([original]).length, 1);
  assert.equal(groupCatalog([{ ...original, copies: 0 }]).length, 1);
  assert.equal(groupCatalog([{ ...original, copies: 1 }]).length, 1);
});

test('restored numbered editions with only labelled production credits join a verified series', () => {
  const first={...book('1','Sample, Volume 1',1),author:'Person One (Translator), Person Two (Letterer)',copies:2,archivedAt:'2026-11-30'};
  const rest=Array.from({length:4},(_,i)=>({...book(String(i+2),`Sample, Volume ${i+2}`,i+2,'Sample'),author:'Story Creator'}));
  assert.equal(groupCatalog([first,...rest])[0].distinctVolumes,4);
  const [series]=groupCatalog([{...first,archivedAt:null},...rest]);
  assert.equal(series.distinctVolumes,5);
  assert.equal(series.copies,6);
  assert.equal(series.author,'Story Creator');
  assert.deepEqual(series.volumes.map(item=>item.id),['1','2','3','4','5']);
  const unrelated={...first,id:'other',author:'Other Story Creator',archivedAt:null};
  const adaptation={...first,id:'novel',bookType:'Light Novel',archivedAt:null};
  assert.equal(groupCatalog([{...first,archivedAt:null},...rest,unrelated,adaptation]).length,3);
});

test('original and romanized titles are searchable in both catalog modes',()=>{const entry={...book('alias','Future Series, Vol. 1',1,'Future Series'),originalTitle:'??',romanizedTitle:'Gensaku',alternativeTitles:['Future Abbreviation','Another Title']};for(const mode of ['series','books'] as const){const group=groupCatalog([entry],mode)[0];assert.ok(matchesCatalogGroup(group,'Gensaku'));assert.ok(matchesCatalogGroup(group,'??'));assert.ok(matchesCatalogGroup(group,'Future Abbreviation'));assert.ok(matchesCatalogGroup(group,'Another Title'));}});
