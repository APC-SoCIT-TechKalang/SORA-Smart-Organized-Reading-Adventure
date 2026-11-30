export const ageRatingOptions = [
  { value: "0", label: "Everyone" },
  { value: "13", label: "Teen" },
  { value: "16", label: "Older Teen" },
] as const;

export function normalizeAgeRating(value: string | number | null | undefined) {
  const text = String(value ?? "").normalize('NFKC').trim().toLowerCase();
  if (!text) return "";
  // Never round Mature/17+/18+ down into a less restrictive category.
  if (/^(?:0|everyone|all ages|all|e(?: \(everyone\))?)$/.test(text)) return "0";
  if (/^(?:(?:ages? )?16(?:\+| and up)?|older teens?(?: \(16\+\))?|ot(?: \(older teen\))?|teen plus|t\+)$/.test(text)) return "16";
  if (/^(?:(?:ages? )?13(?:\+| and up)?|teens?(?: \(13\+\))?|t(?: \(teen\))?)$/.test(text)) return "13";
  if (text === '全年齢対象' || text === '全年齢') return '0';
  const minimum = text.match(/^(13|16)\s*[歳才]\s*以上(?:対象)?$/)?.[1];
  if (minimum) return minimum;
  return "";
}

export function ageRatingLabel(value: string | number | null | undefined) {
  const normalized = normalizeAgeRating(value);
  return ageRatingOptions.find(option => option.value === normalized)?.label ?? "Not rated";
}
