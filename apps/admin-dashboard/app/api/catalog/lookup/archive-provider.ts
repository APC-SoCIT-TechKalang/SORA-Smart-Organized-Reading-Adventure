import { catalogProviderFetch } from '../../../../lib/catalog-provider-fetch.ts';
import { emptyBookMetadata, sameIsbn, type BookMetadata } from './metadata.ts';

export async function archiveEdition(isbn: string): Promise<BookMetadata | null> {
  const url = new URL('https://archive.org/advancedsearch.php');
  url.searchParams.set('q', `isbn:${isbn} AND mediatype:texts`);
  url.searchParams.set('output', 'json'); url.searchParams.set('rows', '3');
  url.searchParams.append('fl[]', 'identifier');
  try {
    const search = await catalogProviderFetch(url);
    if (!search.ok) return null;
    const result = await search.json() as { response?: { docs?: { identifier?: string }[] } };
    for (const item of result.response?.docs ?? []) {
      if (!item.identifier || !/^[a-zA-Z0-9._-]+$/.test(item.identifier)) continue;
      const response = await catalogProviderFetch(`https://archive.org/metadata/${item.identifier}`);
      if (!response.ok) continue;
      const record = await response.json() as { metadata?: Record<string, unknown>; is_dark?: boolean };
      const meta = record.metadata;
      if (!meta || record.is_dark) continue;
      const identifiers = Array.isArray(meta.isbn) ? meta.isbn : [meta.isbn];
      if (!identifiers.some(value => sameIsbn(String(value ?? ''), isbn))) continue;
      const book = emptyBookMetadata(isbn);
      book.sourceUrl = `https://archive.org/details/${item.identifier}`;
      book.title = typeof meta.title === 'string' ? meta.title : '';
      book.authors = (Array.isArray(meta.creator) ? meta.creator : [meta.creator]).filter((value): value is string => typeof value === 'string');
      book.publisher = typeof meta.publisher === 'string' ? meta.publisher : '';
      book.coverUrls = [`https://archive.org/services/img/${item.identifier}`];
      return book;
    }
  } catch { /* Provider failures are not authoritative absence. */ }
  return null;
}
