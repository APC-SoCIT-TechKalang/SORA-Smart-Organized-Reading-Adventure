import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogFailure, completeIsbn13, emptyBookMetadata, googleAdapter, isbn13, jikanAdapter, mergeMangaEnrichment, normalizeIsbn, numericAgeRating, openLibraryAdapter, parseEditionTitle, professionalSynopsis, resolveEditionIdentity, suggestedAgeRating, titleMatches, toFormMetadata, validIsbn, validateCoverUrl } from '../app/api/catalog/lookup/metadata.ts';

test('cover validation requires readable dimensions and rejects small WebP placeholders', async () => {
  const webp = new Uint8Array(600);
  webp.set(new TextEncoder().encode('VP8X'), 12);
  webp[24] = 199; webp[27] = 43; webp[28] = 1;
  const request = async () => new Response(webp, { headers: { 'content-type': 'image/webp' } });
  assert.equal(await validateCoverUrl('https://example.test/edition.webp', request), 'https://example.test/edition.webp');
  webp[24] = 59; webp[27] = 39; webp[28] = 0;
  assert.equal(await validateCoverUrl('https://example.test/small.webp', request), '');
  assert.equal(await validateCoverUrl('https://example.test/unknown.avif', async () => new Response(new Uint8Array(600), { headers: { 'content-type': 'image/avif' } })), '');
});

test('validates ISBN-13, ISBN-10, checksum failures, and scanner formatting', () => {
  assert.equal(normalizeIsbn('978-1-64651-654-4\r\n'), '9781646516544');
  assert.equal(validIsbn('9781646516544'), true);
  assert.equal(validIsbn('0-306-40615-2'), true);
  assert.equal(isbn13('0306406152'), '9780306406157');
  assert.equal(validIsbn('9781646516543'), false);
  assert.equal(completeIsbn13('978193565432'), '9781935654322');
  assert.equal(completeIsbn13('9781646516544'), '9781646516544');
  assert.equal(completeIsbn13('0306406152'), '0306406152');
});

test('adapts the supplied Blue Lock ISBN into trusted catalog fields', () => {
  const metadata = openLibraryAdapter({
    title: 'Blue Lock 1', author_name: ['Muneyuki Kaneshiro', 'Yusuke Nomura'],
    publisher: ['Kodansha Comics'], publish_date: ['2022'], cover_i: 12552345,
    isbn: ['9781646516544', '1646516540'],
  }, '9781646516544');
  assert.equal(metadata.title, 'Blue Lock 1');
  assert.deepEqual(metadata.authors, ['Muneyuki Kaneshiro', 'Yusuke Nomura']);
  assert.equal(metadata.publisher, 'Kodansha Comics');
  assert.equal(metadata.publicationDate, '2022');
  assert.match(metadata.coverUrls[0], /12552345-L\.jpg/);
  const form = toFormMetadata(metadata);
  assert.equal(form.author, 'Muneyuki Kaneshiro');
  assert.equal(form.contributors, 'Yusuke Nomura');
});

test('keeps an illustrator in credits when a manga source identifies the story creator', () => {
  const matched = jikanAdapter({ authors: [
    { name: 'Sample, Artist', type: 'Art' },
    { name: 'Sample, Writer', type: 'Story' },
  ] }, emptyBookMetadata('9781646516544'));
  assert.deepEqual(matched.authors, ['Writer Sample']);
  assert.match(matched.contributors.join(', '), /Artist Sample \(Art\)/);
});

test('extracts explicit manga volumes from title, subtitle and structured edition fields', () => {
  const isbn = '9781646516544';
  for (const [title, expected] of [
    ['Fairy Tail, Vol. 1', '1'], ['Black Clover: Volume 3', '3'],
    ['Naruto, Vol. 72', '72'], ['One Piece 104', '104'],
  ]) assert.equal(parseEditionTitle(title).volume, expected, title);
  assert.equal(googleAdapter({ title: 'Fairy Tail', subtitle: 'Volume 1' }, isbn).volume, '1');
  assert.equal(googleAdapter({ title: 'Black Clover', volumeNumber: '3' }, isbn).volume, '3');
  assert.equal(openLibraryAdapter({ title: 'Naruto', series: ['Naruto, Vol. 72'] }, isbn).volume, '72');
  assert.equal(openLibraryAdapter({ title: 'One Piece', subtitle: 'Romance Dawn' }, isbn).volume, '');
  assert.equal(googleAdapter({ title: 'Fairy Tail, Vol. 1', volumeNumber: '2' }, isbn).volume, '');
});

test('uses exact-ISBN English edition title and never guesses a conflicting volume', () => {
  const isbn = '9781646516544';
  const japanese = googleAdapter({ title: 'ブラッククローバー 3' }, isbn);
  const english = openLibraryAdapter({ title: 'Black Clover, Vol. 3' }, isbn);
  const resolved = resolveEditionIdentity(japanese, [english]);
  assert.equal(resolved.metadata.title, 'Black Clover, Vol. 3');
  assert.equal(resolved.metadata.volume, '3');
  assert.equal(resolved.usedEnglishFallback, true);
  const conflict = resolveEditionIdentity(googleAdapter({ title: 'Naruto, Vol. 1' }, isbn), [openLibraryAdapter({ title: 'Naruto, Vol. 2' }, isbn)]);
  assert.equal(conflict.metadata.volume, '');
  assert.equal(conflict.volumeConflict, true);
});

test('matched manga aliases can provide official English series but no unverified volume', () => {
  const isbn = '9781646516544';
  assert.equal(titleMatches('ワンピース', ['ワンピース', 'One Piece']), true);
  const japanese = openLibraryAdapter({ title: 'ワンピース 1' }, isbn);
  const english = resolveEditionIdentity(japanese, [], 'One Piece', 'Wan Piisu');
  assert.equal(english.metadata.title, 'One Piece 1');
  assert.equal(english.metadata.volume, '1');
  const missing = resolveEditionIdentity(openLibraryAdapter({ title: 'ワンピース' }, isbn), [], 'One Piece', 'Wan Piisu');
  assert.equal(missing.metadata.title, 'One Piece');
  assert.equal(missing.metadata.volume, '');
  const romanized = resolveEditionIdentity(openLibraryAdapter({ title: 'Burakku Kuroba 3' }, isbn), [], 'Black Clover', 'Burakku Kuroba');
  assert.equal(romanized.metadata.title, 'Black Clover 3');
  const exactEnglish = resolveEditionIdentity(
    googleAdapter({ title: 'Burakku Kuroba 3' }, isbn),
    [openLibraryAdapter({ title: 'Black Clover, Vol. 3' }, isbn)],
    'Black Clover', 'Burakku Kuroba',
  );
  assert.equal(exactEnglish.metadata.title, 'Black Clover, Vol. 3');
});

test('distinguishes no results, provider failures, and rate limits', () => {
  assert.equal(catalogFailure([{ status: 200, failed: false }], 0)?.status, 404);
  assert.equal(catalogFailure([{ status: 0, failed: true }, { status: 500, failed: true }], 0)?.status, 503);
  assert.equal(catalogFailure([{ status: 429, failed: true }, { status: 200, failed: false }], 0)?.status, 429);
  assert.equal(catalogFailure([{ status: 429, failed: true }], 1), null);
});

test('rejects informal or slang-filled AI synopsis output', () => {
  assert.equal(professionalSynopsis('mr mad guy gets put into a project lmao'), '');
  assert.equal(professionalSynopsis('A young striker enters an intensive program designed to develop Japan’s leading football forward.'), 'A young striker enters an intensive program designed to develop Japan’s leading football forward.');
});

test('removes source credits and award notes from a synopsis', () => {
  assert.equal(professionalSynopsis("A striker joins a training program. (Source: Kodansha USA) Note: Winner of the 45th Kodansha Manga Award in 2021."), "A striker joins a training program.");
});

test('normalizes and conservatively suggests numeric age ratings', () => {
  assert.equal(numericAgeRating('Teen / 13+'), '13');
  assert.equal(numericAgeRating('16 and up'), '16');
  assert.equal(numericAgeRating('Teen'), '');
  const manga = emptyBookMetadata('9781646516544');
  manga.bookType = 'Manga';
  manga.demographic = 'Shonen';
  assert.equal(suggestedAgeRating(manga), '13');
  manga.bookType = 'Adult Manga';
  assert.equal(suggestedAgeRating(manga), '18');
});

test('rejects broken/non-image cover responses and accepts images', async () => {
  const broken = await validateCoverUrl('https://example.test/broken.jpg', async () => new Response('missing', { status: 404, headers: { 'content-type': 'text/html' } }));
  const png = new Uint8Array(512);
  png.set([0x89, 0x50, 0x4e, 0x47], 0);
  new DataView(png.buffer).setUint32(16, 600);
  new DataView(png.buffer).setUint32(20, 900);
  const image = await validateCoverUrl('https://example.test/cover.png', async () => new Response(png, { status: 200, headers: { 'content-type': 'image/png' } }));
  const placeholder = await validateCoverUrl('https://example.test/no-image-available.png', async () => new Response(png, { status: 200, headers: { 'content-type': 'image/png' } }));
  const tiny = new Uint8Array(png);
  new DataView(tiny.buffer).setUint32(16, 100);
  new DataView(tiny.buffer).setUint32(20, 100);
  const tinyImage = await validateCoverUrl('https://example.test/tiny.png', async () => new Response(tiny, { status: 200, headers: { 'content-type': 'image/png' } }));
  assert.equal(broken, '');
  assert.equal(image, 'https://example.test/cover.png');
  assert.equal(placeholder, '');
  assert.equal(tinyImage, '');
});

test('manga enrichment cannot overwrite trusted edition facts or cover', () => {
  const trusted = emptyBookMetadata('9781646516544');
  trusted.bookType = 'Manga';
  trusted.title = 'Blue Lock 1'; trusted.authors = ['Muneyuki Kaneshiro'];
  trusted.publisher = 'Kodansha Comics'; trusted.coverUrls = ['https://trusted.example/cover.jpg'];
  const manga = emptyBookMetadata('9781646516544');
  manga.bookType = 'Manga';
  manga.title = 'Wrong title'; manga.authors = ['Wrong author']; manga.publisher = 'Wrong publisher';
  manga.coverUrls = ['https://untrusted.example/cover.jpg']; manga.genres = ['Sports']; manga.themes = ['Soccer'];
  manga.description = 'High school strikers enter an intensive program to compete for a place on Japanâ€™s national team.';
  const merged = mergeMangaEnrichment(trusted, manga);
  assert.equal(merged.title, 'Blue Lock 1');
  assert.deepEqual(merged.authors, ['Muneyuki Kaneshiro']);
  assert.equal(merged.publisher, 'Kodansha Comics');
  assert.deepEqual(merged.coverUrls, ['https://trusted.example/cover.jpg']);
  assert.deepEqual(merged.genres, ['Sports']);
  assert.deepEqual(merged.themes, ['Soccer']);
  assert.equal(merged.description, manga.description);
});

test('manga enrichment moves translation credits out of the creator field', () => {
  const edition = emptyBookMetadata('9781974709939');
  edition.title = 'Chainsaw Man, Vol. 1';
  edition.bookType = 'Manga';
  edition.authors = ['Amanda Haley (Translator)', 'Sabrina Heep (Letterer)'];
  const matched = emptyBookMetadata('9781974709939');
  matched.bookType = 'Manga';
  matched.authors = ['Tatsuki Fujimoto'];
  const result = mergeMangaEnrichment(edition, matched);
  assert.deepEqual(result.authors, ['Tatsuki Fujimoto']);
  assert.deepEqual(result.contributors, ['Amanda Haley (Translator)', 'Sabrina Heep (Letterer)']);
});

test('matched English manga metadata can replace Japanese-script creator and series display', () => {
  const edition = emptyBookMetadata('9781974709939');
  edition.title = 'Demon slayer: Kimetsu no yaiba, Volume 1';
  edition.series = 'Demon slayer: Kimetsu no yaiba';
  edition.volume = '1';
  edition.bookType = 'Manga';
  edition.authors = ['吾峠呼世晴'];
  const matched = emptyBookMetadata('9781974709939');
  matched.bookType = 'Manga';
  matched.series = 'Demon Slayer: Kimetsu no Yaiba';
  matched.authors = ['Koyoharu Gotouge'];
  const enriched = mergeMangaEnrichment(edition, matched);
  const resolved = resolveEditionIdentity(enriched, [], matched.series);
  assert.equal(resolved.metadata.series, 'Demon Slayer: Kimetsu no Yaiba');
  assert.deepEqual(resolved.metadata.authors, ['Koyoharu Gotouge']);
});

test('Jikan creator credits in surname-first form become readable without translation', () => {
  const matched = jikanAdapter({ authors: [{ name: 'Gotouge, Koyoharu', type: 'Story & Art' }] }, emptyBookMetadata('9781974709939'));
  assert.deepEqual(matched.authors, ['Koyoharu Gotouge']);
  assert.deepEqual(matched.contributors, ['Koyoharu Gotouge (Story & Art)']);
});


test('adaptation conflicts cannot contaminate novel creators, aliases, genres or synopsis', () => {
  const novel = emptyBookMetadata('9781975301118'); novel.bookType = 'Light Novel'; novel.authors = ['Verified Writer'];
  const manga = emptyBookMetadata(novel.isbn13); manga.bookType = 'Manga'; manga.authors = ['Adaptation Artist']; manga.contributors = ['Adaptation Artist (Art)']; manga.originalTitle = 'Wrong adaptation'; manga.description = 'Wrong synopsis'; manga.genres = ['Action'];
  assert.deepEqual(mergeMangaEnrichment(novel, manga), novel);
  const unknown = emptyBookMetadata(novel.isbn13);
  assert.deepEqual(mergeMangaEnrichment(unknown, manga), unknown);
});
test('series enrichment never fills an unverified volume number', () => {
  const novel = emptyBookMetadata('9781975301118'); novel.bookType = 'Light Novel';
  const series = {...novel, volume:'99', originalTitle:'Verified original', romanizedTitle:'Verified romanization'};
  const merged = mergeMangaEnrichment(novel, series);
  assert.equal(merged.volume, ''); assert.equal(merged.originalTitle, series.originalTitle);
});

test('material labels leave the display title without removing meaningful subtitles', () => {
 const edition=emptyBookMetadata('9781975301118'); edition.bookType='Light Novel'; edition.title='A Future Story (Light Novel) 2'; edition.series='A Future Story (Light Novel)'; edition.volume='2';
 const form=toFormMetadata(edition); assert.equal(form.title,'A Future Story, Vol. 2'); assert.equal(form.series_name,'A Future Story'); assert.equal(form.book_type,'Light Novel');
});
