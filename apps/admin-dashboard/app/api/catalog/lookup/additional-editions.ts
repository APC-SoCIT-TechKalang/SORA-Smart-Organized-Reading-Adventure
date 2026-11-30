import { catalogProviderFetch } from '../../../../lib/catalog-provider-fetch.ts';
import { normalizeAgeRating } from '../../../../lib/age-rating.ts';
import { cleanHtml, googleAdapter, sameIsbn, normalizeContributorCredits, normalizeGenreLabels, type BookMetadata } from './metadata.ts';

const text = (value: unknown) => cleanHtml(value).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&gt;/g, '>').replace(/&lt;/g, '<');
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse the Book node, never a related-product ISBN or a cover URL. */
export function distributorAdapter(html: string, isbn: string): BookMetadata | null {
  const nodes: Record<string, unknown>[] = [];
  const collect = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(collect); return; }
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    if (Array.isArray(item['@graph'])) item['@graph'].forEach(collect);
    if ([item['@type']].flat().includes('Book')) nodes.push(item);
  };
  for (const script of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { collect(JSON.parse(script[1])); } catch { /* Skip malformed unrelated scripts. */ }
  }
  const node = nodes.find(item => sameIsbn(String(item.isbn ?? ''), isbn));
  if (!node || !text(node.name)) return null;
  const authors = [node.author].flat().flatMap(value => {
    if (value && typeof value === 'object') return text((value as Record<string, unknown>).name) || [];
    if (typeof value !== 'string') return [];
    if (!/^https?:/.test(value)) return text(value);
    // Resolve a structured author URL against its named link, never its slug.
    const names = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
      .filter(match => match[1] === value).map(match => text(match[2])).filter(Boolean);
    return [...new Set(names)];
  });
  const details = html.match(/<details[^>]*id=["']product-details["'][^>]*>([\s\S]*?)<\/details>/i)?.[1] ?? '';
  const categories = [...details.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].flatMap(match => text(match[1]).split('>').map(item => item.trim()));
  const book = googleAdapter({ title: text(node.name), authors, description: text(node.description), publisher: text(node.publisher), publishedDate: text(node.datePublished), categories }, isbn);
  book.officialEdition = true;
  book.imprint = text(node.publisherImprint);
  book.bookType = /light novel/i.test(`${book.title} ${categories.join(' ')}`) ? 'Light Novel' : categories.includes('Manga') ? 'Manga' : book.bookType;
  const binding = String(node.bookFormat ?? '');
  if (/ebook|digital|audio/i.test(binding)) book.format = 'Digital';
  else book.binding = /paperback/i.test(binding) ? 'Paperback' : /hardcover/i.test(binding) ? 'Hardcover' : undefined;
  const audience = node.audience && typeof node.audience === 'object' ? node.audience as Record<string, unknown> : {};
  const labels = [node.contentRating, audience.suggestedMinAge].filter(value => value !== undefined && value !== null).map(String);
  book.editionLabels = { age_rating: labels };
  const ratings = new Set(labels.map(normalizeAgeRating));
  book.ageRating = ratings.size === 1 ? [...ratings][0] : '';
  book.coverUrls = [node.image, node.thumbnailURL].flat().filter((value): value is string => typeof value === 'string' && /^https:\/\//.test(value) && value.includes(isbn));
  book.genres = normalizeGenreLabels(book.genres);
  return book;
}

export async function distributorEdition(isbn: string): Promise<BookMetadata | null> {
  const url = `https://www.simonandschuster.net/books/${encodeURIComponent(isbn)}`;
  try {
    const response = await catalogProviderFetch(url);
    if (!response.ok) return null;
    const html = await response.text();
    const book = html.length < 2_000_000 ? distributorAdapter(html, isbn) : null;
    if (book) book.sourceUrl = url;
    return book;
  } catch { return null; }
}

export function sevenSeasAdapter(html: string, isbn: string): BookMetadata | null {
  const section = html.match(/<div[^>]*id=["']volume-meta["'][^>]*>([\s\S]*?)(?:<div[^>]*class=["']description-content|<\/article>)/i)?.[1] ?? '';
  const printIsbn = text(section.match(/<b>ISBN:<\/b>\s*([^<]+)/i)?.[1]);
  if (!sameIsbn(printIsbn, isbn)) return null;
  const title = text(html.match(/<h2[^>]*class=["']topper["'][^>]*>([\s\S]*?)<\/h2>/i)?.[1]).replace(/^Book\s*:\s*/, '');
  if (!title) return null;
  const creditRows = [...section.matchAll(/<p[^>]*>\s*<b>([^<]+):<\/b>([\s\S]*?)<\/p>/gi)];
  const authors: string[] = [], contributors: string[] = [];
  for (const row of creditRows) {
    const role = text(row[1]);
    const names = [...row[2].matchAll(/<span[^>]*class=["']creator["'][^>]*>([\s\S]*?)<\/span>/gi)].map(match => text(match[1])).filter(Boolean);
    if (/^story & art by$/i.test(role) && names.length > 1) contributors.push(...names.map(name => `${name} (Story & Art)`));
    else if (/^(?:story|written|author|story & art) by$/i.test(role)) authors.push(...names);
    else contributors.push(...names.map(name => `${name} (${role.replace(/\s+by$/i, '')})`));
  }
  const description = text(html.match(/<div[^>]*class=["']description-content["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]);
  const label = (name: string) => text(section.match(new RegExp(`<b>${escape(name)}:<\\/b>\\s*([^<]+)`, 'i'))?.[1]);
  const book = googleAdapter({ title, authors, description, publisher: 'Seven Seas Entertainment', publishedDate: label('Release Date') }, isbn);
  book.officialEdition = true;
  book.contributors = normalizeContributorCredits(contributors);
  book.bookType = /light novel/i.test(label('Format')) ? 'Light Novel' : /manga/i.test(label('Format')) ? 'Manga' : book.bookType;
  book.binding = /hardcover/i.test(label('Format')) ? 'Hardcover' : undefined;
  const ratingIds = [...html.matchAll(/<div\b[^>]*class=["']age-rating["'][^>]*id=["']([^"']+)["']/gi)].map(match => match[1]);
  const publisherLabels: Record<string, string> = { all: 'All Ages', 'all-ages': 'All Ages', teen: 'Teen', olderteen: 'Older Teen', 'older-teen': 'Older Teen', olderteen15: '15+', olderteen16: '16+', orderteen16: '16+', olderteen17: '17+', mature: 'Mature (18+)' };
  const ratings = ratingIds.map(id => publisherLabels[id]).filter(Boolean);
  book.editionLabels = { age_rating: ratings };
  const values = new Set(ratings.map(normalizeAgeRating));
  book.ageRating = values.size === 1 ? [...values][0] : '';
  book.coverUrls = [...html.matchAll(/<div[^>]*id=["']volume-cover["'][^>]*>\s*<img[^>]*src=["']([^"']+)["']/gi)].map(match => match[1]).filter(url => url.startsWith('https://sevenseasentertainment.com/'));
  return book;
}

export async function sevenSeasEdition(isbn: string, base: BookMetadata): Promise<BookMetadata | null> {
  if (!/seven seas|airship/i.test(`${base.publisher} ${base.imprint}`) || !base.title) return null;
  // Derive candidates from retrieved titles, then require the page's print ISBN.
  const slug = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const candidates = [slug(base.title), slug(`${base.series} (${base.bookType}) Vol. ${base.volume}`)].filter(Boolean);
  for (const candidate of new Set(candidates)) {
    const url = `https://sevenseasentertainment.com/books/${candidate}/`;
    try {
      const response = await catalogProviderFetch(url);
      if (!response.ok) continue;
      const html = await response.text();
      const book = html.length < 2_000_000 ? sevenSeasAdapter(html, isbn) : null;
      if (book) { book.sourceUrl = url; return book; }
    } catch { /* A failed optional source never suppresses other providers. */ }
  }
  return null;
}

export function vizAdapter(html: string, isbn: string): BookMetadata | null {
  const mainIsbn = text(html.match(/<div[^>]*class=["'][^"']*\bo_isbn13\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]).replace(/^ISBN-13\s*/i, '');
  if (!sameIsbn(mainIsbn, isbn)) return null;
  const heading = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].find(match => /href=["']\/manga-books\//i.test(match[1]))?.[1];
  const title = text(heading);
  if (!title) return null;
  const field = (name: string) => text(html.match(new RegExp(`<strong>${escape(name)}<\\/strong>([\\s\\S]*?)<\\/div>`, 'i'))?.[1]);
  const meta = (name: string) => text(html.match(new RegExp(`<meta[^>]*(?:name|property)="${escape(name)}"[^>]*content="([^"]*)"`, 'i'))?.[1]);
  const author = field('Story and Art by') || field('Story by') || field('Written by');
  const book = googleAdapter({ title, authors: author ? [author] : [], publisher: 'VIZ Media', publishedDate: field('Release'), description: meta('description') }, isbn);
  book.officialEdition = true;
  book.series = text(heading?.match(/<a[^>]*>([\s\S]*?)<\/a>/)?.[1]) || book.series;
  book.bookType = /manga/i.test(field('Category')) ? 'Manga' : /novel/i.test(field('Category')) ? 'Light Novel' : book.bookType;
  book.imprint = field('Imprint');
  const rating = field('Age Rating');
  book.editionLabels = { age_rating: rating ? [rating] : [] };
  book.ageRating = normalizeAgeRating(rating);
  const artist = field('Art by');
  if (artist && artist !== author) book.contributors = [`${artist} (Illustrator)`];
  const cover = meta('og:image');
  if (/^https:\/\//.test(cover)) book.coverUrls = [cover];
  return book;
}

export async function vizEdition(isbn: string, base: BookMetadata): Promise<BookMetadata | null> {
  if (!/\bviz\b/i.test(base.publisher) || !base.series || !/^\d+(?:\.\d+)?$/.test(base.volume)) return null;
  const slug = base.series.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const kind = base.bookType === 'Light Novel' ? 'novel' : 'manga';
  try {
    // Public series listings are crawlable; /search and */more are disallowed.
    const response = await catalogProviderFetch(`https://www.viz.com/manga-books/${kind}/${slug}/all`, { timeoutMs: 6000 });
    if (!response.ok) return null;
    const listing = await response.text();
    if (listing.length > 2_000_000) return null;
    const links = [...new Set([...listing.matchAll(/href=["'](?:https:\/\/www\.viz\.com)?(\/manga-books\/(?:manga|novel|book)\/[^"'?#]+\/product\/\d+)(?:\/paperback)?["']/gi)].map(match => match[1]))];
    const volume = new RegExp(`-volume-${escape(base.volume)}(?:-0)?/product/`);
    for (const link of links.filter(link => volume.test(link)).slice(0, 2)) {
      const url = 'https://www.viz.com' + link;
      const detail = await catalogProviderFetch(url, { timeoutMs: 6000 });
      if (!detail.ok) continue;
      const html = await detail.text();
      const book = html.length < 2_000_000 ? vizAdapter(html, isbn) : null;
      if (book) { book.sourceUrl = url; return book; }
    }
  } catch { /* Keep the exact distributor record when the publisher is unavailable. */ }
  return null;
}
