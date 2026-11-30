import { cleanLabels, hasJapaneseCharacters, isMetadataIdentifier, normalizeAlternativeTitles, normalizeGenreLabels, professionalSynopsis, type BookMetadata, type FormMetadata } from './metadata.ts';
import { synopsisNeedsEnglish } from '../../../../../../shared/catalog-identity.ts';
import { editionAgeRating } from './publisher-provider.ts';

const fields = ['title', 'original_title', 'romanized_title', 'alternative_titles', 'author', 'contributors', 'series_name', 'volume_number', 'publisher', 'imprint', 'publication_date', 'book_type', 'format', 'binding', 'age_rating', 'genres', 'themes', 'demographic', 'description'] as const;
type Field = typeof fields[number];
export type EvidenceRecord = { source: string; metadata: BookMetadata; scope: 'edition' | 'series'; url?: string };
export type Evidence = { id: string; field: Field; excerpt: string; source: string; scope: EvidenceRecord['scope']; url?: string; reading?: boolean };
export type EnrichmentTask = { field: Field; evidence: Evidence[] };
const seriesFields = new Set<Field>(['original_title', 'romanized_title', 'alternative_titles', 'author', 'series_name', 'genres', 'themes', 'demographic', 'description']);
const classification = new Set<Field>(['genres', 'themes']);
const multi = new Set<Field>(['alternative_titles', 'contributors', 'genres', 'themes']);
const key = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const literalLabel = (quote: string, label: string) => {
  const escaped = key(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}])${escaped}(?:$|[^\\p{L}])`, 'u').test(key(quote)) &&
    !new RegExp(`\\b(?:no|not|without|lacks?)\\s+(?:\\w+\\s+)?${escaped}\\b`, 'i').test(quote);
};
const storySignals: Record<string, RegExp> = {
  Sports: /\b(?:sports?|volleyball|basketball|baseball|soccer|football|athletes?|boxing)\b/i,
  Mystery: /\b(?:mystery|detective|investigat\w*|whodunit)\b/i,
  Romance: /\b(?:romance|falls? in love|falling in love|romantic)\b/i,
  Fantasy: /\b(?:fantasy|sorcery|magic|wizards?|dragons?)\b/i,
  Comedy: /\b(?:comedy|hilarious|humorous|slapstick)\b/i,
  Horror: /\b(?:horror|nightmare|terrifying|haunted)\b/i,
  'Science Fiction': /\b(?:science fiction|sci.fi|spacecraft|interstellar)\b/i,
  Adventure: /\b(?:adventure|expedition|quest)\b/i,
  Supernatural: /\b(?:supernatural|cursed spirits?|exorcists?|ghosts?|demons?)\b/i,
  Drama: /\b(?:drama|bullying|betrayal|tragic|trauma|redemption)\b/i,
  Psychological: /\b(?:psychological|mental health|mind games|psychological manipulation)\b/i,
  'Slice of Life': /\b(?:slice.of.life|everyday life|daily life)\b/i,
  Thriller: /\b(?:thriller|suspense|cat.and.mouse)\b/i,
};
const themeSignals: Record<string, RegExp> = {
  Teamwork: /\b(?:work(?:s|ing)? together|teamwork|join(?:s)? forces)\b/i,
  Friendship: /\b(?:friendship|become(?:s)? friends|bond between friends)\b/i,
  Grief: /\b(?:grief|mourn(?:s|ing)?|griev(?:es|ing))\b/i,
  'Coming of Age': /\bcoming.of.age\b/i,
  'Found Family': /\b(?:found family|chosen family)\b/i,
  Revenge: /\b(?:revenge|vengeance|avenge\w*)\b/i,
  Family: /\b(?:family|siblings?|parent\w*|father|mother)\b/i,
  Survival: /\b(?:survival|survive\w*|staying alive)\b/i,
  'School Life': /\b(?:school life|classmates?|high school|middle school)\b/i,
  'Military Conflict': /\b(?:military|battlefield|armed conflict|warfare)\b/i,
  'Political Intrigue': /\b(?:political intrigue|conspirac\w*|power struggle)\b/i,
};

export function synopsisNeedsTranslation(value: string) {
  if (synopsisNeedsEnglish(value)) return true;
  const words = value.toLowerCase().match(/\p{L}+/gu) ?? [];
  const foreign = words.filter(word => /^(?:les|une|dans|avec|est|des|pour|mais|entre|los|las|una|del|sus|con|para|cuando|pero|que|der|die|das|und|mit|eine|einen)$/.test(word));
  const english = words.filter(word => /^(?:the|and|with|from|this|that|their|when|but|are|his|her)$/.test(word));
  return foreign.length >= 2 && foreign.length > english.length * 2;
}

export function synopsisNeedsRefinement(value: string) {
  return synopsisNeedsTranslation(value) || value.length > 950 || /\n{3,}|<[^>]+>|&(?:nbsp|quot|amp);/i.test(value);
}

function values(field: Field, item: BookMetadata): string[] {
  switch (field) {
    case 'title': return [item.title];
    case 'original_title': return [item.originalTitle, hasJapaneseCharacters(item.title) ? item.title : ''];
    case 'romanized_title': return [item.romanizedTitle];
    case 'alternative_titles': return item.alternativeTitles ?? [];
    case 'author': return item.authors;
    case 'contributors': return item.contributors;
    case 'series_name': return [item.series];
    case 'volume_number': return [item.volume];
    case 'publication_date': return [item.publicationDate];
    case 'book_type': return [item.bookType === 'Other' ? '' : item.bookType];
    case 'format': return [item.format === 'Digital' || item.binding ? item.format : ''];
    case 'binding': return [item.binding ?? ''];
    case 'age_rating': return item.officialEdition ? item.editionLabels?.age_rating ?? [] : [];
    case 'genres': return item.genres;
    case 'themes': return item.themes;
    default: return [item[field]];
  }
}

export function buildEnrichmentPlan(metadata: FormMetadata, records: EvidenceRecord[], options: { volumeConflict?: boolean; recheck?: boolean; bulk?: boolean; approved?: boolean; nativeTitle?: boolean; protected?: Partial<FormMetadata> } = {}) {
  let nextId = 0;
  const evidence = (field: Field, classificationOnly = false) => records.flatMap(record => {
    if (record.scope === 'series' && (!seriesFields.has(field) || field === 'description' && options.bulk && !classificationOnly)) return [];
    if (record.scope === 'edition' && record.metadata.isbn13 !== metadata.isbn) return [];
    const reading = record.scope === 'edition' && (field === 'romanized_title' ? record.metadata.titleReading : field === 'author' ? record.metadata.authorReading : '');
    const excerpts = field === 'author' && reading ? [] : values(field, record.metadata);
    return [...excerpts.map(value => ({ value, reading: false })), ...(reading ? [{ value: reading, reading: true }] : [])].filter(item => !!item.value?.trim()).slice(0, 5).map(({ value, reading }) => ({
      id: `E${++nextId}`, field, excerpt: value.trim().slice(0, 2600), source: record.source,
      scope: record.scope, url: record.url ?? record.metadata.sourceUrl, ...(reading ? { reading } : {}),
    }));
  });
  const ratings = evidence('age_rating');
  const ratingValues = new Set(ratings.map(item => editionAgeRating(item.excerpt)));
  const ratingIssue = ratingValues.size > 1 || (ratingValues.size === 1 && ratingValues.has(''));
  const tasks: EnrichmentTask[] = [];
  for (const field of fields) {
    const current = metadata[field] ?? '';
    const protectedValue = options.protected?.[field];
    if (protectedValue && protectedValue !== 'Other' && !(field === 'author' && hasJapaneseCharacters(protectedValue) && !options.approved) || field === 'volume_number' && options.volumeConflict || field === 'age_rating' && ratingIssue) continue;
    const needsAuthorReading = field === 'author' && records.some(record => record.scope === 'edition' && record.metadata.isbn13 === metadata.isbn && record.metadata.authorReading);
    const suspicious = (field === 'title' || field === 'author' || field === 'series_name') &&
      (isMetadataIdentifier(current) || hasJapaneseCharacters(current) && (!options.nativeTitle || needsAuthorReading));
    const missing = !current || field === 'book_type' && current === 'Other';
    const refine = field === 'description' && synopsisNeedsRefinement(current);
    if (!missing && !suspicious && !refine && !(options.recheck && (field === 'description' || classification.has(field)))) continue;
    let candidates = field === 'age_rating' ? ratings : evidence(field);
    if (field === 'description') {
      const currentSource = candidates.find(item => key(professionalSynopsis(item.excerpt)) === key(professionalSynopsis(current.trim().slice(0, 2600))));
      if (current) candidates = currentSource ? [currentSource] : [];
      else if (candidates.some(item => item.scope === 'edition')) candidates = candidates.filter(item => item.scope === 'edition');
    }
    if (classification.has(field)) candidates = [...candidates, ...evidence('description', true)];
    // When exact facts disagree, don't ask the model to choose which edition
    // claim is correct. Multi-value fields and source text use separate rules.
    if (field === 'author' && candidates.some(item => item.reading) && hasJapaneseCharacters(current)) {
      candidates = candidates.filter(item => item.reading);
    }
    if (!multi.has(field) && field !== 'description' && field !== 'age_rating') {
      const edition = candidates.filter(item => item.scope === 'edition');
      if (edition.length) candidates = edition;
      if (new Set(candidates.map(item => key(item.excerpt))).size > 1) continue;
    }
    if (candidates.length) tasks.push({ field, evidence: candidates.slice(0, 6) });
  }
  return { tasks, ratingIssue };
}

export type EvidenceSuggestion = { field: Field; value: string; evidenceId: string; quote: string; operation?: 'translate' | 'extract' | 'romanize' };
export function validateEvidenceSuggestions(raw: unknown, tasks: EnrichmentTask[]) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 32).flatMap((input: unknown) => {
    if (!input || typeof input !== 'object') return [];
    const item = input as Partial<EvidenceSuggestion>;
    if (typeof item.value !== 'string' || typeof item.quote !== 'string' || !item.value.trim() || !item.quote.trim()) return [];
    const task = tasks.find(candidate => candidate.field === item.field);
    const evidence = task?.evidence.find(candidate => candidate.id === item.evidenceId);
    if (!task || !evidence || !key(evidence.excerpt).includes(key(item.quote))) return [];
    const field = task.field;
    let value = item.value.trim();
    if (value.length > (field === 'description' ? 1800 : 250) || /[<>]/.test(value)) return [];
    let review = false;
    if (item.operation === 'romanize') {
      if (!evidence.reading || !['author', 'romanized_title'].includes(field) || key(item.quote) !== key(evidence.excerpt) ||
          !/^[\p{Script=Latin}\p{M}0-9 .,'’\-]+$/u.test(value) || !/\p{Script=Latin}/u.test(value)) return [];
      review = true;
    } else if (field === 'age_rating') {
      if (evidence.scope !== 'edition' || value !== editionAgeRating(evidence.excerpt)) return [];
    } else if (field === 'description') {
      value = professionalSynopsis(value);
      if (item.operation === 'translate') {
        if (!synopsisNeedsTranslation(evidence.excerpt) || synopsisNeedsTranslation(value)) return [];
        review = true;
      } else {
        // Require complete source sentences in their original order. A matching
        // fragment alone is insufficient evidence for new plot claims.
        const sentences = value.split(/(?<=[.!?])\s+/);
        const source = professionalSynopsis(evidence.excerpt).split(/(?<=[.!?])\s+/).map(key);
        let index = -1;
        for (const sentence of sentences) {
          index = source.indexOf(key(sentence), index + 1);
          if (index < 0) return [];
        }
      }
      if (!value) return [];
      review ||= evidence.scope === 'series';
    } else if (classification.has(field)) {
      const labels = field === 'genres' ? normalizeGenreLabels([value]) : cleanLabels([value]);
      if (labels.length !== 1) return [];
      value = labels[0];
      const direct = evidence.field === field && (field === 'genres' ? normalizeGenreLabels([evidence.excerpt]) : [evidence.excerpt]).some(label => key(label) === key(value));
      const japaneseSignals: Record<string, RegExp> = { Action: /アクション|格闘/, Supernatural: /超常現象|悪霊|退魔師/, Fantasy: /魔法|魔術/, Mystery: /推理|謎解き/, Romance: /恋愛|恋物語/, Friendship: /友情/, Revenge: /復讐/ };
      const sourced = evidence.field === 'description' && (japaneseSignals[value]?.test(item.quote) || (field === 'genres'
        ? storySignals[value]?.test(item.quote) || literalLabel(item.quote, value)
        : literalLabel(item.quote, value) || Object.entries(themeSignals).some(([label, pattern]) => key(label) === key(value) && pattern.test(item.quote!))));
      if (!direct && !sourced) return [];
      review = !direct;
    } else {
      if (evidence.field !== field || key(evidence.excerpt) !== key(value)) return [];
      value = evidence.excerpt;
      if (['title', 'author', 'romanized_title', 'series_name'].includes(field) && hasJapaneseCharacters(value)) return [];
      if (isMetadataIdentifier(value)) return [];
    }
    return [{ field, value, review, evidence }];
  });
}

export function applyEvidenceSuggestions(metadata: FormMetadata, suggestions: ReturnType<typeof validateEvidenceSuggestions>) {
  const applied: typeof suggestions = [];
  for (const field of fields) {
    const proposals = suggestions.filter(item => item.field === field);
    if (!proposals.length) continue;
    const authoritative = proposals.filter(item => item.evidence.scope === 'edition');
    const choices = authoritative.length && !multi.has(field) ? authoritative : proposals;
    const distinct = [...new Map(choices.map(item => [key(item.value), item.value])).values()];
    if (!multi.has(field) && distinct.length !== 1) continue;
    const separator = field === 'alternative_titles' ? '; ' : ', ';
    const output = field === 'alternative_titles'
      ? normalizeAlternativeTitles(distinct, [metadata.title, metadata.series_name, metadata.original_title, metadata.romanized_title]).join(separator)
      : distinct.join(separator);
    if (output && output !== metadata[field]) {
      metadata[field] = output;
      applied.push(...choices);
    }
  }
  return applied;
}
