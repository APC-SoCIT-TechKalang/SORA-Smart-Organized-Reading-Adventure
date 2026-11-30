import test from 'node:test';import assert from 'node:assert/strict';
import {recoverSeriesMetadata} from '../app/api/catalog/lookup/series-recovery.ts';
import {publisherAdapter,yenPressAdapter,parseYenEditionIndex} from '../app/api/catalog/lookup/publisher-provider.ts';
import {emptyBookMetadata,toFormMetadata,mergeMetadata,googleAdapter} from '../app/api/catalog/lookup/metadata.ts';
import {applyAiSuggestions,parseEnrichment} from '../app/api/catalog/lookup/ai-enrichment.ts';
import {emptyBulkRow,recoverBatchSeries} from '../components/admin/book-batch.ts';

test('verified queue metadata survives unrelated review warnings and stays within the adaptation', () => {
  const title = 'Future Series';
  const donor = {isbn:'9781642751376',series_name:title,book_type:'Manga',author:'A Writer',original_title:'原題',romanized_title:'Gendai',alternative_titles:'An Alias',genres:'Fantasy',themes:'Magic'};
  const target = {isbn:'9781975374181',series_name:title,book_type:'Manga',author:'A WRITER'};
  const [source, manga, novel] = recoverBatchSeries([
    {...emptyBulkRow(),...donor,seriesEvidence:donor,reviewReasons:['age rating']},
    {...emptyBulkRow(),...target,seriesEvidence:target,volume_number:'2',age_rating:'16',description:'Second volume synopsis',contributors:'B Artist',reviewReasons:['genres']},
    {...emptyBulkRow(),...target,book_type:'Light Novel',seriesEvidence:{...target,book_type:'Light Novel'}},
  ]);
  assert.equal(source.age_rating, '');
  assert.equal(manga.original_title, '原題');
  assert.equal(manga.romanized_title, 'Gendai');
  assert.equal(manga.alternative_titles, 'An Alias');
  assert.equal(manga.genre, 'Fantasy');
  assert.equal(manga.tags, 'Magic');
  assert.equal(manga.author, 'A WRITER');
  assert.equal(manga.description, 'Second volume synopsis');
  assert.equal(manga.age_rating, '16');
  assert.equal(manga.contributors, 'B Artist');
  assert.equal(manga.volume_number, '2');
  assert.deepEqual(manga.reviewReasons, []);
  assert.equal(novel.original_title, '');
});

test('publisher parser accepts explicit supported age ratings and leaves mature editions for review', () => {
  const isbn = '9781642751376';
  const html = rating => `<span data-component="book-detail-meta-isbn">${isbn}</span><h1 data-component="book-detail-meta-title">Future Series, Vol. 1</h1><div data-component="book-detail-meta-age-rating">${rating}</div>`;
  assert.equal(publisherAdapter(html('Older Teen (16+)'), isbn)?.ageRating, '16');
  assert.equal(publisherAdapter(html('Mature (18+)'), isbn)?.ageRating, '');
  assert.equal(publisherAdapter(html('Suggested grade 13'), isbn)?.ageRating, '');
});

test('Yen genre labels before the ISBN panel are retained, but ratings stay edition-specific', () => {
  const isbn = '9781642751376';
  const page = `<a href="/genres?genre=horror">Horror</a><h1>Fixture title</h1><section class="book-details">
    <a href="/genres?genre=drama">Drama</a><!-- Main --><span>ISBN</span><p>${isbn}</p>
    <span>Age Rating</span><p>OT (Older Teen)</p><!-- Digital --><span>ISBN</span><p>9781642751390</p>
    <span>Age Rating</span><p>Mature (18+)</p></section>`;
  assert.deepEqual(yenPressAdapter(page, isbn)?.genres, ['Drama']);
  assert.equal(yenPressAdapter(page, isbn)?.ageRating, '16');
  assert.equal(yenPressAdapter(page, '9781642751390')?.ageRating, '');
});

test('distributor merchandising categories do not imply manga or become story genres', () => {
  const isbn = '9781642751376';
  const page = `<h1 data-component="book-detail-meta-title">Fixture card game</h1>
    <span data-component="book-detail-meta-isbn">${isbn}</span>
    <a data-component="book-detail-meta-category-link">Manga &amp; Graphic Novels</a>
    <a data-component="book-detail-meta-category-link">Media Tie-ins</a>
    <a data-component="book-detail-meta-category-link">Crime &amp; Mystery</a>`;
  const record = publisherAdapter(page, isbn);
  assert.equal(record?.bookType, 'Other');
  assert.deepEqual(record?.genres, ['Crime', 'Mystery']);
});
const form=()=>({...toFormMetadata(emptyBookMetadata('9781642751376')),series_name:'Future Series',book_type:'Light Novel',title:'Future Series, Vol. 1',volume_number:'1',cover_image_url:'https://example.test/one.jpg'});
test('exact publisher display title and credits survive lower-confidence metadata', () => {
  const isbn = '9781642751376';
  const html = '<h1 data-component="book-detail-meta-title">The Future Series, Vol. 2: Bright Days</h1><span data-component="book-detail-meta-isbn">' + isbn + '</span><div data-component="book-detail-meta-author">Author <a>A Writer</a></div><div data-component="book-detail-meta-author">Illustrated by <a>An Artist</a></div><div data-component="book-detail-meta-author">Art <a>An Artist</a></div>';
  const official = publisherAdapter(html, isbn)!;
  const secondary = googleAdapter({ title: 'Future Series 2', authors: ['Other Writer'] }, isbn);
  secondary.contributors = ['Other Artist (Illustrator)'];
  const result = toFormMetadata(mergeMetadata(official, secondary));
  assert.equal(result.title, 'The Future Series, Vol. 2: Bright Days');
  assert.equal(result.author, 'A Writer');
  assert.equal(result.contributors, 'An Artist (Illustrator)');
});
test('unanimous same adaptation recovers shared fields without altering edition details',()=>{const target=form();const before={...target};const peers=[{isbn:'other',series_name:'Future Series',book_type:'Light Novel',author:'A Writer',original_title:'??',romanized_title:'Gensaku',description:'Different volume',cover_image_url:'other',volume_number:'2'},{isbn:'third',series_name:'Future Series',book_type:'Light Novel',author:'A Writer'}];recoverSeriesMetadata(target,peers);assert.equal(target.author,'A Writer');assert.equal(target.original_title,'??');for(const k of ['title','isbn','volume_number','cover_image_url','description'] as const)assert.equal(target[k],before[k]);});
test('manga, spin-offs and conflicting creator records cannot fill a novel writer',()=>{const target=form();recoverSeriesMetadata(target,[{book_type:'Manga',series_name:'Future Series',author:'Artist'},{book_type:'Light Novel',series_name:'Future Series Returns',author:'Other'}]);assert.equal(target.author,'');const result=recoverSeriesMetadata(target,[{book_type:'Light Novel',series_name:'Future Series',author:'First'},{book_type:'Light Novel',series_name:'Future Series',author:'Second'}]);assert.equal(target.author,'');assert.ok(result.conflicts.includes('author'));});
test('publisher exact edition separates contributor roles and rejects generic or other ISBN pages',()=>{const html='<h1 data-component="book-detail-meta-title">Future Series (Light Novel) Vol. 2</h1><span data-component="book-detail-meta-isbn">9781642751376</span><button data-isbn="9781642751390"></button><div data-component="book-detail-meta-author">Author <a>A Writer</a></div><div data-component="book-detail-meta-author">Illustrated by <a>An Artist</a></div>';const record=publisherAdapter(html,'9781642751376');assert.equal(record?.volume,'2');assert.equal(record?.bookType,'Light Novel');assert.deepEqual(record?.authors,['A Writer']);assert.deepEqual(record?.contributors,['An Artist (Illustrator)']);assert.equal(publisherAdapter(html,'9781642751390'),null);});
test('AI cannot replace ISBN, volume or cover, and unsupported synopsis stays empty',()=>{const target=form();const suggestion=parseEnrichment({confidence:'high',display_volume:'99',display_author:'An Invented Author',description:'Invented events',book_type:'Manga',genres:'Mystery'});assert.ok(suggestion);applyAiSuggestions(target,suggestion,{titles:[target.title],authors:[],series:[target.series_name]});assert.equal(target.book_type,'Light Novel');assert.equal(target.volume_number,'1');assert.equal(target.cover_image_url,'https://example.test/one.jpg');assert.equal(target.description,'');});

test('series credits never import foreign edition translators or assistants',async()=>{const {mergeMangaEnrichment}=await import('../app/api/catalog/lookup/metadata.ts');const edition=emptyBookMetadata('9781642751376');edition.bookType='Light Novel';edition.contributors=['An Artist (Illustrator)'];const source={...edition,contributors:['Another Spelling (Illustration)','A Translator (Translator (French))','An Assistant (Assistant)']};assert.deepEqual(mergeMangaEnrichment(edition,source).contributors,['An Artist (Illustrator)']);});

test('Yen Press verifies ISBN and ignores unrelated navigation genre links',()=>{const page='<a href="/genres?genre=horror">Horror</a><h1>Future Series, Vol. 2 (light novel)</h1><span>ISBN</span><p>9781642751376</p><p>Author: <span>A Writer</span></p><section class="book-details"><a href="/genres?genre=fantasy">Fantasy</a></section>';const record=yenPressAdapter(page,'9781642751376');assert.equal(record?.bookType,'Light Novel');assert.deepEqual(record?.genres,['Fantasy']);assert.equal(yenPressAdapter(page,'9781642751390'),null);});

test('publisher sitemap discovers canonical ISBN URLs without guessing a title',()=>{
  const index = parseYenEditionIndex('<urlset><loc>https://yenpress.com/titles/9781975374198-an-edition</loc><loc>https://example.com/titles/9781975374181-other</loc></urlset>');
  assert.equal(index.get('9781975374198'),'https://yenpress.com/titles/9781975374198-an-edition');
  assert.equal(index.has('9781975374181'),false);
});
test('Yen Press reads format from the panel for the requested ISBN',()=>{
  const page = '<h1>Example, Vol. 1 (manga)</h1><section class="book-details"><!-- Digital --><span>ISBN</span><p>9781975374198</p><!-- Main --><span>ISBN</span><p>9781975374181</p></section>';
  assert.equal(yenPressAdapter(page,'9781975374198')?.format,'Digital');
  assert.equal(yenPressAdapter(page,'9781975374181')?.format,'Physical');
});
