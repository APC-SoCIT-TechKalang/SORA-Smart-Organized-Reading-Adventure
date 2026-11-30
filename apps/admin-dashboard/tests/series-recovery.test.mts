import test from 'node:test';import assert from 'node:assert/strict';
import {recoverSeriesMetadata} from '../app/api/catalog/lookup/series-recovery.ts';
import {publisherAdapter,yenPressAdapter,parseYenEditionIndex} from '../app/api/catalog/lookup/publisher-provider.ts';
import {emptyBookMetadata,toFormMetadata,mergeMetadata,googleAdapter} from '../app/api/catalog/lookup/metadata.ts';
import {applyAiSuggestions,parseEnrichment} from '../app/api/catalog/lookup/ai-enrichment.ts';
const form=()=>({...toFormMetadata(emptyBookMetadata('9781642751376')),series_name:'Future Series',book_type:'Light Novel',title:'Future Series, Vol. 1',volume_number:'1',cover_image_url:'https://example.test/one.jpg'});
test('exact publisher display title and credits survive lower-confidence metadata', () => {
  const isbn = '9781642751376';
  const html = '<h1 data-component="book-detail-meta-title">The Future Series, Vol. 2: Bright Days</h1><button data-isbn="' + isbn + '"></button><div data-component="book-detail-meta-author">Author <a>A Writer</a></div><div data-component="book-detail-meta-author">Illustrated by <a>An Artist</a></div><div data-component="book-detail-meta-author">Art <a>An Artist</a></div>';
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
test('publisher exact edition separates contributor roles and rejects generic or other ISBN pages',()=>{const html='<h1 data-component="book-detail-meta-title">Future Series (Light Novel) Vol. 2</h1><button data-isbn="9781642751376"></button><div data-component="book-detail-meta-author">Author <a>A Writer</a></div><div data-component="book-detail-meta-author">Illustrated by <a>An Artist</a></div>';const record=publisherAdapter(html,'9781642751376');assert.equal(record?.volume,'2');assert.equal(record?.bookType,'Light Novel');assert.deepEqual(record?.authors,['A Writer']);assert.deepEqual(record?.contributors,['An Artist (Illustrator)']);assert.equal(publisherAdapter(html,'9781642751390'),null);});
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
