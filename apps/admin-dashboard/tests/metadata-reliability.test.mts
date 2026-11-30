import assert from 'node:assert/strict';
import test from 'node:test';
import { distributorAdapter, sevenSeasAdapter, vizAdapter } from '../app/api/catalog/lookup/additional-editions.ts';
import { publisherAdapter, editionAgeRating } from '../app/api/catalog/lookup/publisher-provider.ts';
import { emptyBookMetadata, mergeMetadata, toFormMetadata } from '../app/api/catalog/lookup/metadata.ts';
import { normalizeAgeRating } from '../lib/age-rating.ts';
import { standardCatalogTitle } from '../lib/catalog-title.ts';
import { assignMissingQueueRatings, bulkRowError, emptyBulkRow, markAllBooksReviewed, mergeLookupIntoQueue } from '../components/admin/book-batch.ts';
import { decodeRegistrationDraft, encodeRegistrationDraft } from '../lib/registration-draft.ts';

const isbn = '9781974710027';
const node = { '@type': 'Book', isbn, name: 'Example Voyage, Vol. 3', author: 'https://www.simonandschuster.net/authors/example/123', publisher: 'Example Publisher', bookFormat: 'https://schema.org/Paperback', description: 'Friends embark on a fantasy adventure.', contentRating: 'Teen', image: `https://example.org/${isbn}.jpg` };
const page = (value = node) => `<script type="application/ld+json">${JSON.stringify({ '@graph': [value] })}</script><a href="${node.author}">A Pen Name</a><details id="product-details"><a>Comics &amp; Graphic Novels &gt; Manga &gt; Fantasy</a></details>`;

test('distributor Book evidence recovers a named creator and meaningful categories for the exact ISBN', () => {
  const book = distributorAdapter(page(), isbn)!;
  assert.equal(book.title, node.name);
  assert.deepEqual(book.authors, ['A Pen Name']);
  assert.deepEqual(book.genres, ['Fantasy']);
  assert.equal(book.ageRating, '13');
  assert.equal(book.binding, 'Paperback');
  assert.equal(book.bookType, 'Manga');
  assert.equal(distributorAdapter(page({ ...node, isbn: '9781974710034' }), isbn), null);
  assert.deepEqual(distributorAdapter(page({ ...node, author: 'https://unknown.example/author-slug' }), isbn)?.authors, []);
  assert.equal(distributorAdapter(page({ ...node, bookFormat: 'https://schema.org/EBook' }), isbn)?.format, 'Digital');
});

test('Seven Seas recovery requires the print ISBN, preserving named roles and explicit ratings', () => {
  const html = `<h2 class="topper">Book: Example Voyage (Light Novel) Vol. 3</h2><div id="volume-cover"><img src="https://sevenseasentertainment.com/cover.jpg"><div class="age-rating" id="teen"></div></div><div id="volume-meta"><p><b>Story by:</b><span class="creator"><a>SingleName</a></span></p><p><b>Art by:</b><span class="creator"><a>An Illustrator</a></span></p><p><b>Format:</b> Light Novel</p><p><b>ISBN:</b> ${isbn}</p><div class="description-content"><p>A verified premise.</p></div>`;
  const book = sevenSeasAdapter(html, isbn)!;
  assert.equal(book.bookType, 'Light Novel');
  assert.deepEqual(book.authors, ['SingleName']);
  assert.match(book.contributors[0], /An Illustrator/);
  assert.equal(book.ageRating, '13');
  assert.equal(sevenSeasAdapter(html, '9781974710034'), null);
  const mature = sevenSeasAdapter(html.replace('id="teen"', 'id="mature"'), isbn)!;
  assert.equal(mature.ageRating, '');
  assert.deepEqual(mature.editionLabels?.age_rating, ['Mature (18+)']);
});

test('VIZ ratings belong to the displayed ISBN, never a related product or a demographic', () => {
  const html = `<h2><a href="/manga-books/manga/example/all">Example</a>, Vol. 3</h2><div class="o_isbn13 mar-b-md"><strong>ISBN-13</strong> ${isbn}</div><div><strong>Story and Art by</strong> Confirmed Creator</div><div><strong>Category</strong> Manga</div><div><strong>Age Rating</strong><a href="/ratings"></a>&nbsp;Teen Plus</div><meta name="description" content="A friend's recorded adventure.">`;
  const book = vizAdapter(html,isbn)!;
  assert.equal(book.ageRating,'16');
  assert.equal(book.description,"A friend's recorded adventure.");
  assert.deepEqual(book.authors,['Confirmed Creator']);
  assert.equal(vizAdapter(html,'9781974710034'),null);
  assert.equal(vizAdapter(html.replace('Teen Plus','Mature'),isbn)?.ageRating,'');
});

test('ratings cannot weaken mature restrictions, and explicit distributor minimums are supported', () => {
  for (const label of ['17+', '18+', '18', 'Mature', 'Mature (18+)', 'Age 18', '12', 'unknown']) {
    assert.equal(normalizeAgeRating(label), '');
    assert.equal(editionAgeRating(label), '');
  }
  assert.equal(editionAgeRating('16 and up'), '16');
  const book = publisherAdapter(`<span data-component="book-detail-meta-isbn">${isbn}</span><h1 data-component="book-detail-meta-title">Example 1</h1><meta name="description" content="A verified premise. 16 and up.">`, isbn)!;
  assert.equal(book.ageRating, '16');
  assert.equal(publisherAdapter(`<span data-component="book-detail-meta-isbn">${isbn}</span><h1 data-component="book-detail-meta-title">Example 1</h1><meta name="description" content="A sixteen-year-old travels home.">`, isbn)?.ageRating, '');
});

test('metadata merge fills unknown types and bindings without dropping rating evidence or digital protection', () => {
  const primary = { ...emptyBookMetadata(isbn), officialEdition: true, bookType: 'Other' };
  const secondary = { ...emptyBookMetadata(isbn), officialEdition: true, bookType: 'Manga', binding: 'Hardcover', format: 'Digital', editionLabels: { age_rating: ['18+'] } };
  const combined = mergeMetadata(primary, secondary);
  assert.equal(combined.bookType, 'Manga');
  assert.equal(combined.format, 'Digital');
  assert.equal(combined.binding, 'Hardcover');
  assert.deepEqual(combined.editionLabels?.age_rating, ['18+']);
});

test('display normalization removes only material labels and retains official subtitles and decimals', () => {
  for (const [title, series, volume, expected] of [
    ['Example (light novel), Vol. 2: The Next Story (Start)', 'Example', '2', 'Example, Vol. 2: The Next Story (Start)'],
    ['Example (Manga) 3', 'Example', '3', 'Example, Vol. 3'],
    ['Example Vol. 1.5', 'Example', '1.5', 'Example, Vol. 1.5'],
    ['Example Deluxe Edition 1', 'Example Deluxe Edition', '1', 'Example Deluxe Edition 1'],
  ]) assert.equal(standardCatalogTitle(title, series, volume, 'Light Novel'), expected);
  assert.equal(toFormMetadata({ ...emptyBookMetadata(isbn), officialEdition: true, title: 'Example (Light Novel) Vol. 2: Subtitle', series: 'Example', volume: '2', bookType: 'Light Novel' }).title, 'Example, Vol. 2: Subtitle');
});

test('rechecks populate queue fields, retain librarian edits, verified bindings and unsupported rating protection', () => {
  const row = { ...emptyBulkRow(), isbn, queueId: 'a', quantity: 3, author: 'Approved Name', editedFields: ['author'], format: 'Hardcover', shelf_location: 'Shelf A2' };
  const found = { ...emptyBulkRow(), isbn, title: 'Recovered Title', author: 'Another Name', genre: 'Fantasy', format: 'Physical', unsupportedAgeRating: true };
  const result = mergeLookupIntoQueue(row, found);
  assert.equal(result.author, 'Approved Name');
  assert.equal(result.title, 'Recovered Title');
  assert.equal(result.quantity, 3);
  assert.equal(result.shelf_location, 'Shelf A2');
  assert.equal(result.format, 'Hardcover');
  assert.match(bulkRowError(markAllBooksReviewed([result])[0]), /not supported/);
  const restored = decodeRegistrationDraft(encodeRegistrationDraft({ rows: [result], requestIds: [] }))!.rows[0];
  assert.equal(restored.unsupportedAgeRating, true);
  assert.deepEqual(restored.editedFields, ['author']);
  assert.equal(mergeLookupIntoQueue(row, { ...found, format: 'Digital' }).format, 'Digital');
});

test('selected rating assignment leaves other rows and existing verified ratings untouched', () => {
  const rows = ['a','b','c'].map(queueId => ({ ...emptyBulkRow(), queueId }));
  rows[1].age_rating = '16';
  const result = assignMissingQueueRatings(rows, new Set(['a','b']), '13');
  assert.deepEqual(result.map(row => row.age_rating), ['13','16','']);
});
