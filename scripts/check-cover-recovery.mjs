// Public provider checks only. Does not access application credentials or inventory.
import { catalogProviderFetch } from '../apps/admin-dashboard/lib/catalog-provider-fetch.ts';
import { openLibraryAdapter, sameIsbn, validateCoverUrl } from '../apps/admin-dashboard/app/api/catalog/lookup/metadata.ts';
import { archiveEdition } from '../apps/admin-dashboard/app/api/catalog/lookup/archive-provider.ts';

const isbns = process.argv.length > 2 ? process.argv.slice(2) : ['9781646516544','9781646516551','9781646516568','9781646516575','9781646516629','9780316371247','9780316315302'];
let metadataCount = 0, coverCount = 0;
for (const isbn of isbns) {
  let title = '', covers = [];
  try {
    const response = await catalogProviderFetch(`https://openlibrary.org/isbn/${isbn}.json`);
    if (response.ok) {
      const record = await response.json();
      if ([...(record.isbn_13 ?? []), ...(record.isbn_10 ?? [])].some(value => sameIsbn(value, isbn))) {
        const metadata = openLibraryAdapter(record, isbn);
        title = metadata.title; covers = metadata.coverUrls;
      }
    }
    covers.push(`https://images.randomhouse.com/cover/${isbn}`);
    const checked = await Promise.all(covers.map(url => validateCoverUrl(url)));
    let count = checked.filter(Boolean).length;
    if (!count) {
      const archive = await archiveEdition(isbn);
      if (archive) {
        title ||= archive.title;
        count = (await Promise.all(archive.coverUrls.map(url => validateCoverUrl(url)))).filter(Boolean).length;
      }
    }
    if (title) metadataCount++;
    if (count) coverCount++;
    console.log(JSON.stringify({ isbn, title: title || null, validatedCovers: count }));
  } catch { console.log(JSON.stringify({ isbn, error: 'Temporary provider failure' })); }
}
console.log(JSON.stringify({ total: isbns.length, metadataCount, coverCount }));
