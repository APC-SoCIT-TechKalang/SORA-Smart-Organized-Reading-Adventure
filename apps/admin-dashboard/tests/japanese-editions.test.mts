import assert from 'node:assert/strict';
import test from 'node:test';
import { ndlEdition, shogakukanEdition, japaneseIsbn } from '../app/api/catalog/lookup/japanese-editions.ts';
import { toFormMetadata } from '../app/api/catalog/lookup/metadata.ts';
import { buildEnrichmentPlan, validateEvidenceSuggestions } from '../app/api/catalog/lookup/evidence-enrichment.ts';

const isbn = '9784098506545';

test('publisher recovery requires an edition ISBN field and preserves native title and credits', () => {
  const html = `<h1>架空の物語 ２</h1><div class="author_list"><a href="/author?cd=42">山田太郎</a></div>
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
  const { tasks } = buildEnrichmentPlan(toFormMetadata(book), [{ source: 'Shogakukan', metadata: book, scope: 'edition' }]);
  assert.ok(tasks.some(task => task.field === 'description'));
  assert.ok(!tasks.some(task => task.field === 'romanized_title'));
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
