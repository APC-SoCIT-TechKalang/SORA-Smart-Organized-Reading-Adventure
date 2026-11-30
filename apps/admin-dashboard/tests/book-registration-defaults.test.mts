import test from 'node:test';
import assert from 'node:assert/strict';
import { registrationDate } from '../lib/book-registration-defaults.ts';
import { bulkRowError, emptyBulkRow, markAllBooksReviewed, sortRegistrationQueue } from '../components/admin/book-batch.ts';

test('registration order is stable and numeric despite provider completion order', () => {
  const rows = [10, 2, 1].map(n => ({ ...emptyBulkRow(), isbn: String(n), series_name: 'Sample', volume_number: String(n) }));
  assert.deepEqual(sortRegistrationQueue(rows).map(row => row.volume_number), ['1','2','10']);
  assert.deepEqual(rows.map(row => row.volume_number), ['10','2','1']);
});

test('registration defaults use the Manila calendar date across UTC midnight', () => {
  assert.equal(registrationDate(new Date('2026-11-30T17:00:00Z')), '2026-12-01');
});

test('mark all reviewed clears review gates without bypassing invalid fields or archives', () => {
  const row = { ...emptyBulkRow(), isbn: '9781646516544', title: 'Book', author: 'A B', genre: 'Sports',
    book_type: 'Manga', age_rating: '13', shelf_location: 'Shelf A1', reviewReasons: ['author'], reviewed: false };
  const archived = { ...row, archived: true };
  const missing = { ...row, title: '' };
  const reviewed = markAllBooksReviewed([row, archived, missing]);
  assert.equal(bulkRowError(reviewed[0]), '');
  assert.match(bulkRowError(reviewed[1]), /Restore/);
  assert.match(bulkRowError(reviewed[2]), /Title is required/);
  assert.equal(row.reviewed, false);
  assert.equal(reviewed[1].reviewed, false);
  assert.equal(reviewed[0].isbn, row.isbn);
});
