export const ageRatingOptions = [
  { value: "0", label: "Everyone" },
  { value: "13", label: "Teen" },
  { value: "16", label: "Older Teen" },
] as const;

export function normalizeAgeRating(value: string | number | null | undefined) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return "";
  if (/^(everyone|all ages|all|e)$/.test(text)) return "0";
  if (/^(older teen|older teens|ot|16\+)$/.test(text)) return "16";
  if (/^(teen|teens|t|13\+)$/.test(text)) return "13";
  const numeric = Number.parseInt(text, 10);
  if (!Number.isFinite(numeric) || numeric < 0) return "";
  return numeric >= 16 ? "16" : numeric >= 13 ? "13" : "0";
}

export function ageRatingLabel(value: string | number | null | undefined) {
  const normalized = normalizeAgeRating(value);
  return ageRatingOptions.find(option => option.value === normalized)?.label ?? "Not rated";
}
