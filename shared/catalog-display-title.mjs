/** Presentation only: edition numbering comes from verified metadata, never an arbitrary trailing number. */
export function standardCatalogTitle(title, series = '', volume = '', bookType = '') {
  const clean = value => String(value ?? '').normalize('NFKC').replace(/\s*\((?:manga|light novel)\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  let display = clean(title).replace(/\b(?:vol(?:ume)?\.?[,.\s]*){2,}(?=\d)/gi, 'Volume ')
    .replace(/(\b(?:vol(?:ume)?\.?\s*)(\d+(?:\.\d+)?))(?:[,\s]+vol(?:ume)?\.?\s*\2)+\s*$/gi, '$1');
  const name = clean(series).replace(/[,.:\s-]+(?:vol(?:ume)?\.?|book)\s*[,.:\s-]*$/i, '').trim();
  const number = String(volume ?? '').trim();
  if (!/manga|light novel/i.test(bookType) || !name || /[\u3040-\u30ff\u3400-\u9fff]/u.test(name) ||
      !/^\d+(?:\.\d+)?$/.test(number) || /omnibus|deluxe|collector|edition|\d+\s*[-–]\s*\d+|\d+\s*-in-\s*\d+/i.test(`${display} ${name}`)) return display;
  const comparable = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const parts = display.match(/^(.*?)[,\s:–—-]+(?:(?:vol(?:ume)?\.?|book)\s*#?\s*)?(\d+(?:\.\d+)?)\s*(?::\s*(.+))?$/i);
  if (parts && comparable(parts[1]) === comparable(name) && Number(parts[2]) === Number(number)) {
    display = `${name.replace(/[,\s]+$/, '')}, Vol. ${Number(number)}${parts[3] ? ': ' + parts[3] : ''}`;
  } else if (!display || comparable(display) === comparable(name)) {
    display = `${name.replace(/[,\s]+$/, '')}, Vol. ${Number(number)}`;
  }
  return display;
}
