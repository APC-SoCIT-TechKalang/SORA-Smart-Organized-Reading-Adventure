// Clean malformed volume markers, without removing numbers from series names.
export function cleanSeriesName(value: string): string {
  let name = value.normalize('NFKC').trim();
  for (let i = 0; i < 5; i++) {
    const next = name.replace(/(?:[,.:\s-]+)(?:vol(?:ume)?\.?|book)\s*[,.:\s-]*$/i, '').trim();
    if (next === name) break;
    name = next;
  }
  return name;
}

export function cleanVolumeMarkers(value: string): string {
  return value.normalize('NFKC')
    .replace(/\b(?:vol(?:ume)?\.?[,.\s]*){2,}(?=\d)/gi, 'Volume ')
    .replace(/(\b(?:vol(?:ume)?\.?\s*)(\d+(?:\.\d+)?))(?:[,\s]+vol(?:ume)?\.?\s*\2)+\s*$/gi, '$1');
}

export function synopsisNeedsEnglish(value: string): boolean {
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff]/u.test(value);
}
