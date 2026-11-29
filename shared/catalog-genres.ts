/** Keep source identifiers and catalog facets out of the public genre field. */
const identifier = /^(?:franchise|series|collectionid|subjectid|source|sourceid|workid|id|isbn|tag|category)\s*:/i;
const materialOrAudience = /^(?:manga|light novels?|adult manga|comics?(?:\s*(?:&|and)\s*graphic novels?)?|graphic novels?|fiction|juvenile fiction|young adult|adult|children|shonen|shounen|shojo|shoujo|seinen|josei|general)$/i;
const sourceNoise = /(?:best[ -]?seller|new york times|translations? into|accessible book|juvenile literature|comic books, strips|protected daisy)/i;
export const isMetadataIdentifier = (value: string) => identifier.test(value.trim());

export function genreNeedsReview(input: string): boolean {
  return input.split(/[,;|/]+/).some(raw => {
    const value = raw.trim();
    return Boolean(value && (identifier.test(value) || sourceNoise.test(value) || /[\u3040-\u30ff\u3400-\u9fff]/u.test(value)
      || /https?:|[_{}\[\]]|\d{5,}/i.test(value)));
  });
}

export function normalizeGenreLabels(input: string | string[], limit = 10, excluded: string[] = []): string[] {
  const values = Array.isArray(input) ? input : [input];
  const seen = new Set<string>();
  const excludedKeys = new Set(excluded.map(value => value.normalize('NFKC').trim().toLocaleLowerCase('en')).filter(Boolean));
  const result: string[] = [];
  for (const raw of values.flatMap(value => value.split(/[,;|/]+/))) {
    const value = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!value || value.length > 60 || identifier.test(value) || sourceNoise.test(value)
      || materialOrAudience.test(value) || /[\u3040-\u30ff\u3400-\u9fff]/u.test(value)
      || /https?:|[_{}\[\]]|\d{5,}|\s--\s/i.test(value)) continue;
    const words = value.toLocaleLowerCase('en').split(' ').map((word, index) =>
      index > 0 && /^(?:of|and|the|in|a|an|to|for|with)$/.test(word) ? word
        : word.replace(/(^|[-/])([a-z])/g, (_, prefix: string, letter: string) => prefix + letter.toUpperCase()));
    const label = words.join(' ');
    const key = label.toLocaleLowerCase('en');
    if (seen.has(key) || excludedKeys.has(key)) continue;
    seen.add(key);
    result.push(label);
    if (result.length >= limit) break;
  }
  return result;
}
