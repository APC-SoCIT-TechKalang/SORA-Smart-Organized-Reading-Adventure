import test from 'node:test';
import assert from 'node:assert/strict';
import { genreNeedsReview, normalizeGenreLabels, catalogFacets } from '../../../shared/catalog-genres.ts';
import { cleanBookGenres, parseBookBatch, bulkRowError } from '../components/admin/book-batch.ts';

test('normalizes English genres and removes source identifiers and material labels', () => {
  const raw = 'franchise:葬送のフリーレン, fantasy, slice of life, FANTASY, science fiction, romantic comedy, school life, Manga, subjectid:12345';
  assert.deepEqual(normalizeGenreLabels(raw), ['Fantasy', 'Slice of Life', 'Science Fiction', 'Romantic Comedy', 'School Life']);
  assert.deepEqual(cleanBookGenres(raw), ['Fantasy', 'Slice of Life', 'Science Fiction', 'Romantic Comedy']);
  assert.deepEqual(catalogFacets(raw).themes, ['School Life']);
  assert.equal(genreNeedsReview(raw), true);
  assert.deepEqual(normalizeGenreLabels('Fantasy, Example Series', 10, ['Example Series']), ['Fantasy']);
});

test('import queue requires review for raw identifiers and rejects identifier-only genres', () => {
  const rows = parseBookBatch('isbn,title,author,genre,quantity,shelf\n9781646516544,Example Volume,Sample Author,"franchise:原作, fantasy",1,Shelf A1');
  assert.equal(rows[0].genre, 'Fantasy');
  assert.deepEqual(rows[0].reviewReasons, ['genre']);
  assert.match(bulkRowError({ ...rows[0], genre: 'franchise:原作', reviewReasons: [] }), /meaningful genre/);
});
