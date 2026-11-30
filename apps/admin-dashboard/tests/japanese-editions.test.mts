import assert from 'node:assert/strict';
import test from 'node:test';
import { ndlEdition, shogakukanEdition, japaneseIsbn } from '../app/api/catalog/lookup/japanese-editions.ts';
import { aniListAdapter, googleAdapter, toFormMetadata, validateCoverUrl } from '../app/api/catalog/lookup/metadata.ts';
import { verifiedJapaneseNames } from '../app/api/catalog/lookup/series-providers.ts';
import { buildEnrichmentPlan, validateEvidenceSuggestions } from '../app/api/catalog/lookup/evidence-enrichment.ts';

const isbn = '9784098506545';

test('publisher recovery requires an edition ISBN field and preserves native title and credits', () => {
  const html = `<h1>架空の物語 ２</h1><div class="author_list"><a href="/author?cd=42">山田太郎</a></div>
    <meta property="og:image" content="https://shogakukan-comic.jp/book-images/ogp/books/${isbn}.jpg">
    <img data-src="/book-images/w400/books/${isbn}.jpg"><div class="volume_detail_table">
    <div class="detail_block detail_paper"><table><tr><th>ISBN</th><td>${isbn}</td></tr><tr><th>発売日</th><td>2024/04/15</td></tr></table></div>
    <dl><dt>内容紹介</dt><dd><div>格闘と友情の物語。</div></dd></dl>`;
  assert.equal(japaneseIsbn(isbn), true);
  assert.equal(japaneseIsbn('9781974710027'), false);
  assert.equal(shogakukanEdition(html, '9784098507757'), null);
  assert.equal(shogakukanEdition(html.replace('<th>ISBN</th>', '<th>Related</th>'), isbn), null);
  const book = shogakukanEdition(html, isbn)!;
  assert.equal(book.title, '架空の物語 ２');
  assert.equal(book.series, '架空の物語');
  assert.equal(book.volume, '2');
  assert.deepEqual(book.authors, ['山田太郎']);
  assert.equal(book.publicationDate, '2024-04-15');
  assert.equal(book.ageRating, '');
  assert.deepEqual(book.coverUrls, [`https://shogakukan-comic.jp/book-images/w400/books/${isbn}.jpg`]);
  assert.deepEqual(shogakukanEdition(html.replace('/w400/', '/ogp/'), isbn)?.coverUrls, []);
  assert.equal(toFormMetadata(book).title, '架空の物語, Vol. 2');
  assert.equal(toFormMetadata(book).original_title, '架空の物語 ２');
  const withRating = (rating: string) => shogakukanEdition(html.replace('</table>', `<tr><th>対象年齢</th><td>${rating}</td></tr></table>`), isbn);
  assert.equal(withRating('１６歳以上')?.ageRating, '16');
  assert.equal(withRating('１８歳以上')?.ageRating, '');
  assert.deepEqual(withRating('１８歳以上')?.editionLabels?.age_rating, ['１８歳以上']);
  const { tasks } = buildEnrichmentPlan(toFormMetadata(book), [{ source: 'Shogakukan', metadata: book, scope: 'edition' }]);
  assert.ok(tasks.some(task => task.field === 'description'));
  assert.ok(!tasks.some(task => task.field === 'romanized_title'));
});

test('a native title and same creator corroborate a catalog romanization for the same adaptation', () => {
  const base = { ...googleAdapter({ title: '架空の物語 第２巻', authors: ['山田太郎'] }, isbn), bookType: 'Manga' };
  const info = { title: { native: '架空の物語', romaji: 'Kakū no Monogatari' }, format: 'MANGA', staff: {
    edges: [{ role: 'Story & Art', node: { name: { native: '山田 太郎', full: 'Tarō Yamada' } } }],
  } };
  const match = (value: typeof info) => ({ metadata: aniListAdapter(value, base), source: 'AniList', status: 200 });
  assert.equal(toFormMetadata(base).title, '架空の物語, Vol. 2');
  assert.deepEqual(verifiedJapaneseNames(base, [match(info)]), {
    title: { value: 'Kakū no Monogatari', source: 'AniList' }, author: { value: 'Tarō Yamada', source: 'AniList' },
  });
  assert.equal(verifiedJapaneseNames(base, [match({ ...info, format: 'NOVEL' })]).title, undefined);
  assert.equal(verifiedJapaneseNames(base, [match({ ...info, staff: { edges: [] } })]).author, undefined);
  assert.equal(verifiedJapaneseNames(base, [match(info), match({ ...info, title: { ...info.title, romaji: 'Different name' } })]).title, undefined);
});

test('international cover validation excludes landscape promotional images', async () => {
  const fakePng = (width: number, height: number) => {
    const bytes = new Uint8Array(512);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return async () => new Response(bytes, { headers: { 'Content-Type': 'image/png' } });
  };
  const url = 'https://example.org/cover.png';
  assert.equal(await validateCoverUrl(url, fakePng(1200, 630), true), '');
  assert.equal(await validateCoverUrl(url, fakePng(400, 569), true), url);
  assert.equal(await validateCoverUrl(url, fakePng(1200, 630)), url);
});

test('NDL uses ISBN identifiers, keeps publisher imprints separate, and supplies attested readings for review', () => {
  const item = `<item><dc:title>架空物語</dc:title><dc:creator>山田, 太郎, 1980-</dc:creator>
    <dcndl:creatorTranscription>ヤマダ, タロウ, 1980-</dcndl:creatorTranscription>
    <dcndl:titleTranscription>カクウ モノガタリ</dcndl:titleTranscription><dcndl:volume>2</dcndl:volume>
    <dc:identifier xsi:type="dcndl:ISBN">978-4-09-850654-5</dc:identifier>
    <dcndl:genre>ライトノベル</dcndl:genre><dcndl:seriesTitle>文庫</dcndl:seriesTitle>
    <dc:publisher>出版社</dc:publisher><dc:format>電子資料</dc:format></item>`;
  const book = ndlEdition(`<rss>${item}</rss>`, isbn)!;
  assert.equal(ndlEdition(`<rss>${item}${item}</rss>`, isbn), null);
  assert.equal(ndlEdition(`<rss>${item.replace('dcndl:ISBN', 'dcndl:JPNO')}</rss>`, isbn), null);
  assert.equal(book.series, '架空物語');
  assert.equal(book.imprint, '文庫');
  assert.equal(book.bookType, 'Light Novel');
  assert.equal(book.format, 'Digital');
  const { tasks } = buildEnrichmentPlan(toFormMetadata(book), [{ source: 'National Diet Library', metadata: book, scope: 'edition' }]);
  const reading = tasks.find(task => task.field === 'author')!.evidence[0];
  const proposal = { field: 'author', value: 'Yamada Taro', evidenceId: reading.id, quote: reading.excerpt, operation: 'romanize' };
  assert.equal(validateEvidenceSuggestions([proposal], tasks)[0]?.review, true);
  assert.deepEqual(validateEvidenceSuggestions([{ ...proposal, quote: '山田 太郎' }], tasks), []);
  assert.deepEqual(validateEvidenceSuggestions([{ ...proposal, field: 'title' }], tasks), []);
});
