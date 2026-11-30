/** Keep source identifiers and catalog facets out of the public genre field. */
const identifier = /^(?:franchise|series|collectionid|subjectid|source|sourceid|workid|id|isbn|tag|category)\s*:/i;
const materialOrAudience = /^(?:manga|light novels?|adult manga|comics?(?:\s*(?:&|and)\s*graphic novels?)?|graphic novels?|fiction|juvenile fiction|young adult|adult|children|shonen|shounen|shojo|shoujo|seinen|josei|general)$/i;
const sourceNoise = /(?:best[ -]?seller|new york times|translations? into|accessible book|juvenile literature|comic books, strips|protected daisy)/i;
export const isMetadataIdentifier = (value) => identifier.test(value.trim());

export function genreNeedsReview(input) {
  return input.split(/[,;|/]+/).some(raw => {
    const value = raw.trim();
    return Boolean(value && (identifier.test(value) || sourceNoise.test(value) || /[\u3040-\u30ff\u3400-\u9fff]/u.test(value)
      || /https?:|[_{}[\]]|\d{5,}/i.test(value)));
  });
}

const genreAliases = {
  'action and adventure': ['Action', 'Adventure'],
  'crime and mystery': ['Crime', 'Mystery'],
  'sci fi': ['Science Fiction'],
  'science fiction': ['Science Fiction'],
  'slice of life': ['Slice of Life'],
  'historical fiction': ['Historical'],
  'sport': ['Sports'],
  'sports': ['Sports'],
  'humor': ['Comedy'],
  'humour': ['Comedy'],
  'superheroes': ['Superhero'],
};
const merchandising = /^(?:(?:anime|media|movie|movie & tv) tie.ins?|adaptations?|award winners?|paperback|digital|manga & graphic novels|more (?:manga|graphic novels)[.…]*|pop culture|film & tv|license & brand publishing|modern fiction|graphic novel)$/i;

export function normalizeGenreLabels(input, limit = 10, excluded = []) {
  const values = Array.isArray(input) ? input : [input];
  const seen = new Set();
  const excludedKeys = new Set(excluded.map(value => value.normalize('NFKC').trim().toLocaleLowerCase('en')).filter(Boolean));
  const result = [];
  for (const raw of values.flatMap(value => value.split(/[,;|/]+/))) {
    const value = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!value || value.length > 60 || identifier.test(value) || sourceNoise.test(value)
      || materialOrAudience.test(value) || /[\u3040-\u30ff\u3400-\u9fff]/u.test(value)
      || /https?:|[_{}[\]]|\d{5,}|\s--\s/i.test(value)) continue;
    const words = value.toLocaleLowerCase('en').split(' ').map((word, index) =>
      index > 0 && /^(?:of|and|the|in|a|an|to|for|with)$/.test(word) ? word
        : word.replace(/(^|[-/])([a-z])/g, (_, prefix, letter) => prefix + letter.toUpperCase()));
    const label = words.join(' ');
    const key = label.toLocaleLowerCase('en');
    if (merchandising.test(key) || excludedKeys.has(key)) continue;
    for (const canonical of genreAliases[key.replace(/-/g, ' ')] ?? [label]) {
      const canonicalKey = canonical.toLowerCase();
      if (seen.has(canonicalKey) || excludedKeys.has(canonicalKey)) continue;
      seen.add(canonicalKey);
      result.push(canonical);
      if (result.length >= limit) break;
    }
    if (result.length >= limit) break;
  }
  return result;
}

/** Source taxonomies often mix story genres with themes and tropes. */
export function catalogFacets(genres, themes = '') {
  const thematic = /^(?:isekai|reincarnation|school life|military|military conflict|video game related|video games|cooking|food|friendship|family|revenge|survival|coming of age|political intrigue)$/i;
  const labels = normalizeGenreLabels(genres);
  const supplied = (Array.isArray(themes) ? themes : [themes]).flatMap(value => String(value).split(/[,;|]+/)).map(value => value.trim()).filter(Boolean);
  const combined = [...supplied, ...labels.filter(value => thematic.test(value))];
  return { genres: labels.filter(value => !thematic.test(value)), themes: [...new Map(combined.map(value => [value.toLowerCase(), value])).values()] };
}
