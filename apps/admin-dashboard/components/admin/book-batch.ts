import { recoverSeriesMetadata, seriesKey, type SeriesEvidence } from '../../app/api/catalog/lookup/series-recovery.ts';
import type { FormMetadata } from '../../app/api/catalog/lookup/metadata.ts';
import { normalizeAgeRating } from "../../lib/age-rating.ts";
import { genreNeedsReview, catalogFacets } from "../../../../shared/catalog-genres.ts";
import { isNonphysicalEditionFormat } from "../../../../shared/catalog-format.ts";

export type BulkBookRow = {
  editedFields?: string[];
  unsupportedAgeRating?: boolean;
  diagnosticReport?: import("../../lib/enrichment-diagnostic-report.ts").EnrichmentReport;
  seriesEvidence?: SeriesEvidence;
  queueId?: string;
  isbn: string;
  title: string;
  author: string;
  original_title: string;
  romanized_title: string;
  alternative_titles?: string;
  contributors: string;
  series_name: string;
  volume_number: string;
  publisher: string;
  publication_date: string;
  imprint: string;
  genre: string;
  tags: string;
  demographic: string;
  description: string;
  format: string;
  book_type: string;
  age_rating: string;
  shelf_location: string;
  quantity: number;
  cover_image_url?: string;
  coverCandidates?: string[];
  archived?: boolean;
  condition_notes?: string;
  acquisition_date?: string;
  existingBookId?: number;
  reviewReasons?: string[];
  reviewed?: boolean;
  metadataValidated?: boolean;
};

export function removeQueuedRows(rows: BulkBookRow[], ids: ReadonlySet<string>) {
  return rows.filter(row => !row.queueId || !ids.has(row.queueId));
}

export const emptyBulkRow = (): BulkBookRow => ({
  isbn: "", title: "", author: "", original_title: "", romanized_title: "", alternative_titles: "",
  contributors: "", series_name: "", volume_number: "", publisher: "",
  publication_date: "", imprint: "", genre: "", tags: "", demographic: "",
  description: "", format: "Physical",
  book_type: "", age_rating: "", shelf_location: "",
  quantity: 1,
});

export function validBookIsbn(input: string) {
  if (!/^[0-9Xx\s-]+$/.test(input)) return false;
  const value = input.toUpperCase().replace(/[\s-]/g, "");
  if (/^97[89]\d{10}$/.test(value)) {
    const sum = [...value.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    return (10 - sum % 10) % 10 === Number(value[12]);
  }
  if (/^\d{9}[\dX]$/.test(value)) {
    return [...value].reduce((total, digit, index) => total + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0) % 11 === 0;
  }
  return false;
}

export function parseBookBatch(text: string): BulkBookRow[] {
  const delimiter = text.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  const cells: string[][] = [[]];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells[cells.length - 1].push(field.trim()); field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index++;
      cells[cells.length - 1].push(field.trim()); field = "";
      cells.push([]);
    } else field += char;
  }
  if (quoted) throw new Error("The CSV has an unclosed quoted field.");
  cells[cells.length - 1].push(field.trim());
  const [header, ...records] = cells;
  const names = header.map(value => value.toLowerCase().replace(/[^a-z0-9]/g, ""));
  if (!names.includes("isbn")) throw new Error("The first row must contain an ISBN column.");
  const column = (record: string[], ...aliases: string[]) => record[names.findIndex(name => aliases.includes(name))] ?? "";
  const rows = records.filter(record => record.some(Boolean)).map(record => {
    const quantity = column(record, "quantity", "copies", "copycount");
    return {
      isbn: column(record, "isbn", "baseisbn"),
      title: column(record, "title"), author: column(record, "author"),
      original_title: column(record, "originaltitle"),
      romanized_title: column(record, "romanizedtitle"),
      alternative_titles: column(record, "alternativetitles", "aliases"),
      contributors: column(record, "contributors"),
      series_name: column(record, "series", "seriesname"),
      volume_number: column(record, "volume", "volumenumber"),
      publisher: column(record, "publisher"),
      publication_date: column(record, "publicationdate"),
      imprint: column(record, "imprint"),
      genre: catalogFacets(column(record, "genre")).genres.join(", "), tags: catalogFacets(column(record, "genre"), column(record, "tags", "themes")).themes.join(', '),
      reviewReasons: genreNeedsReview(column(record, "genre")) ? ["genre"] : [],
      demographic: column(record, "demographic"),
      description: column(record, "description", "synopsis"),
      format: column(record, "format") || "Physical",
      book_type: column(record, "booktype"),
      age_rating: normalizeAgeRating(column(record, "agerating")),
      shelf_location: column(record, "shelf", "shelflocation"),
      quantity: quantity === "" ? 1 : Number(quantity),
      cover_image_url: column(record, "coverimageurl", "coverurl"),
      condition_notes: column(record, "condition", "conditionnotes"),
      acquisition_date: column(record, "acquisitiondate", "dateacquired"),
    };
  });
  if (!rows.length) throw new Error("Add at least one book below the header row.");
  if (rows.length > 5_000) throw new Error("An import can contain at most 5,000 source rows.");
  return rows;
}

export function bulkRowError(row: BulkBookRow) {
  if (isNonphysicalEditionFormat(row.format)) return "Digital edition. Scan the ISBN printed on the physical book.";
  if (row.unsupportedAgeRating) return "The source rating is not supported by the current reader access categories. Do not downgrade it; ask an administrator.";
  if (row.archived) return "Restore this archived edition or remove it from the queue before registration.";
  if (!validBookIsbn(row.isbn)) return "Enter a valid ISBN-10 or ISBN-13.";
  if (!Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 100) return "Quantity must be between 1 and 100 copies per row.";
  if (!/^Shelf A[1-5]$/.test(row.shelf_location)) return "Select a shelf.";
  if (!row.existingBookId && !row.title.trim()) return "Title is required.";
  if (!row.existingBookId && !row.author.trim()) return "Enter the credited author name.";
  if (!row.existingBookId && !cleanBookGenres(row.genre).length) return "Choose a meaningful genre; source identifiers and material types are not genres.";
  if (!row.existingBookId && !["0", "13", "16"].includes(row.age_rating)) return "Choose Everyone, Teen, or Older Teen.";
  if (!row.existingBookId && !["Manga", "Light Novel", "Adult Manga"].includes(row.book_type)) return "Choose a book type.";
  if (row.reviewReasons?.length && !row.reviewed) return `Review ${row.reviewReasons.join(", ")} and confirm the metadata.`;
  return "";
}

/** A librarian explicitly assigns one rating only to selected, unrated rows. */
export function assignMissingQueueRatings(rows: BulkBookRow[], selected: ReadonlySet<string>, rating: string): BulkBookRow[] {
  const value = normalizeAgeRating(rating);
  if (!value) return rows;
  return rows.map(row => row.queueId && selected.has(row.queueId) && !row.age_rating && !row.existingBookId && !row.unsupportedAgeRating
    ? { ...row, age_rating: value, editedFields: [...new Set([...(row.editedFields ?? []), 'age_rating'])], reviewReasons: row.reviewReasons?.filter(reason => reason !== 'age rating') }
    : row);
}

export function mergeLookupIntoQueue(row: BulkBookRow, found: BulkBookRow): BulkBookRow {
  const next = { ...row };
  const preserve = new Set(['quantity', 'queueId', 'shelf_location', 'condition_notes', 'acquisition_date', ...(row.editedFields ?? [])]);
  for (const [field, value] of Object.entries(found)) {
    if (preserve.has(field)) continue;
    if (value !== undefined && value !== '' || ['reviewReasons', 'metadataValidated', 'reviewed', 'unsupportedAgeRating', 'diagnosticReport', 'seriesEvidence'].includes(field)) {
      (next as unknown as Record<string, unknown>)[field] = value;
    }
  }
  // Physical/digital identity is a protection, never a librarian-editable override.
  if (found.format === 'Digital' || row.format === 'Digital') next.format = 'Digital';
  else if (found.format === 'Physical' && /^(?:Paperback|Hardcover)$/.test(row.format)) next.format = row.format;
  next.reviewed = false;
  return next;
}

export function markAllBooksReviewed(rows: BulkBookRow[]): BulkBookRow[] {
  return rows.map(row => row.archived ? row : { ...row, reviewed: true });
}

export function sortRegistrationQueue(rows: BulkBookRow[]): BulkBookRow[] {
  return [...rows].sort((a,b) => (a.series_name || a.title).localeCompare(b.series_name || b.title, undefined, { numeric: true })
    || (a.volume_number ? Number(a.volume_number) : Infinity) - (b.volume_number ? Number(b.volume_number) : Infinity)
    || a.isbn.localeCompare(b.isbn));
}

export function normalizeBookIsbn(input: string) {
  const value = input.toUpperCase().replace(/[\s-]/g, "");
  if (!/^\d{9}[\dX]$/.test(value) || !validBookIsbn(value)) return value;
  const prefix = `978${value.slice(0, 9)}`;
  const sum = [...prefix].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return `${prefix}${(10 - sum % 10) % 10}`;
}

export function cleanBookGenres(input: string) {
  return catalogFacets(input).genres;
}

export function catalogGenreSummary(input: string, limit = 100) {
  const selected: string[] = [];
  for (const genre of cleanBookGenres(input)) {
    const candidate = [...selected, genre].join(", ");
    if (candidate.length > limit) break;
    selected.push(genre);
  }
  return selected.join(", ") || "General";
}

export function expandBookQuantities(rows: BulkBookRow[]) {
  return rows.flatMap(row => Array.from({ length: row.quantity }, () => ({ ...row, quantity: 1 })));
}

export const bookImportTemplate = [
  "isbn,title,author,original_title,romanized_title,alternative_titles,contributors,series_name,volume_number,publisher,publication_date,imprint,genre,tags,demographic,description,book_type,format,age_rating,quantity,shelf,condition,acquisition_date,cover_image_url",
  '9781646516544,"Blue Lock, Vol. 1",Muneyuki Kaneshiro,,,,Yusuke Nomura,Blue Lock,1,Kodansha Comics,2022-06-21,,Sports,"Competition,Football",Shonen,"A high-stakes football competition.",Manga,Physical,Teen,1,Shelf A2,Good,2026-11-26,',
].join("\r\n");

export function fillRepeatedBooks(rows: BulkBookRow[]) {
  const firstByIsbn = new Map<string, BulkBookRow>();
  return rows.map(row => {
    const isbn = normalizeBookIsbn(row.isbn);
    const first = firstByIsbn.get(isbn);
    if (first && validBookIsbn(row.isbn)) return {
      ...row,
      title: first.title, author: first.author, genre: first.genre,
      book_type: first.book_type, age_rating: first.age_rating,
      original_title: first.original_title, romanized_title: first.romanized_title, alternative_titles: first.alternative_titles,
      contributors: first.contributors, series_name: first.series_name,
      volume_number: first.volume_number, publisher: first.publisher,
      publication_date: first.publication_date, imprint: first.imprint,
      tags: first.tags, demographic: first.demographic,
      description: first.description, format: row.format === "Digital" ? row.format : first.format,
      existingBookId: first.existingBookId,
    };
    if (isbn) firstByIsbn.set(isbn, row);
    return row;
  });
}

export function recoverBatchSeries(rows:BulkBookRow[]):BulkBookRow[]{
  const form = (row: BulkBookRow) => ({...row, isbn: normalizeBookIsbn(row.isbn), genres: row.genre,
    themes: row.tags, cover_image_url: row.cover_image_url || ""}) as FormMetadata;
  const groupKey = (row: Pick<BulkBookRow, "book_type" | "series_name">) => `${row.book_type}:${seriesKey(row.series_name)}`;
  const groups = new Map<string, SeriesEvidence[]>();
  for (const row of rows) {
    if (!row.series_name || row.archived) continue;
    const evidence = row.seriesEvidence;
    if (!evidence?.series_name || !evidence.book_type || evidence.isbn !== normalizeBookIsbn(row.isbn)) continue;
    const key = groupKey(row);
    if (key !== groupKey({series_name: evidence.series_name, book_type: evidence.book_type})) continue;
    const peers = groups.get(key) ?? [];
    peers.push(evidence);
    groups.set(key, peers);
  }
  return rows.map(row => {
    if (row.existingBookId || row.reviewed || !row.seriesEvidence?.series_name ||
        row.seriesEvidence.book_type !== row.book_type || row.seriesEvidence.isbn !== normalizeBookIsbn(row.isbn) ||
        seriesKey(row.seriesEvidence.series_name) !== seriesKey(row.series_name)) return row;
    const metadata = form(row);
    const { applied } = recoverSeriesMetadata(metadata, groups.get(groupKey(row)) ?? []);
    if (!applied.length) return row;
    return {...row, author: metadata.author, original_title: metadata.original_title,
      romanized_title: metadata.romanized_title, alternative_titles: metadata.alternative_titles,
      genre: metadata.genres, tags: metadata.themes, demographic: metadata.demographic,
      reviewReasons: row.reviewReasons?.filter(reason => !(reason === "genres" && !row.genre && metadata.genres)
        && !(reason === "author" && !row.author && metadata.author)),
      metadataValidated: !(row.reviewReasons ?? []).some(reason =>
        !(reason === "genres" && !row.genre && metadata.genres) && !(reason === "author" && !row.author && metadata.author)),
    };
  });
}
