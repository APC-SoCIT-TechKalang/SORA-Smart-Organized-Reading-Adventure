export type AnalyticsBook = { id: number; title: string; author: string; volume: number | null; cover: string | null; format: string | null; sessions: number; copies: number };
export type AnalyticsPresentation = {
  layout?: "cards" | "table" | "chart";
  rows?: { label: string; value: number }[];
  metrics: { label: string; value: number }[];
  books: (AnalyticsBook & { badge: string; reason: string })[];
  actions: { title: string; explanation: string }[];
  interpretation: string;
  note: string;
};
const text = (value: unknown, length: number) => typeof value === "string" ? value.trim().slice(0, length) : "";
export function buildPresentation(raw: Record<string, unknown>, evidence: { mostUsed: AnalyticsBook[]; leastUsed: AnalyticsBook[]; sessions: number | null; uniqueReaders: number | null; readingMinutes: number | null; unavailable: string[] }) : AnalyticsPresentation {
  const mode = raw.bookMode;
  const usable = !["sessions", "books", "copies"].some(source => evidence.unavailable.includes(source));
  const source = usable ? mode === "least" || mode === "low" ? evidence.leastUsed : mode === "most" || mode === "acquisition" ? evidence.mostUsed : [] : [];
  const format = raw.format === "Manga" || raw.format === "Light Novel" ? raw.format : null;
  const books = source.filter(book => !format || book.format === format || format === "Manga" && book.format === "Adult Manga").slice(0, typeof raw.limit === "number" ? Math.max(1, Math.min(20, Math.floor(raw.limit))) : 5).map(book => ({ ...book, badge: mode === "most" ? "Most Read" : mode === "least" ? "Least Read" : mode === "low" ? "Low Activity" : "Acquisition Candidate", reason: mode === "acquisition" ? `${book.sessions} recorded sessions across ${book.copies} copies; check concurrent use before adding stock.` : "" }));
  const actions = Array.isArray(raw.actions) ? raw.actions.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const title = text(row.title, 90), explanation = text(row.explanation, 240);
    return title && explanation ? [{ title, explanation }] : [];
  }).slice(0, 5) : [];
  return {
    layout: raw.layout === "table" || raw.layout === "chart" ? raw.layout : "cards",
    metrics: ["most", "least", "low", "acquisition"].includes(String(mode)) ? [] : [{ label: "Reading sessions", value: evidence.sessions }, { label: "Unique readers", value: evidence.uniqueReaders }, { label: "Reading minutes", value: evidence.readingMinutes }].filter((item): item is { label: string; value: number } => item.value !== null),
    books, actions, interpretation: text(raw.interpretation, 450),
    note: [text(raw.note, 240), usable && ["most", "least", "low", "acquisition"].includes(String(mode)) && !books.length ? "No catalog volumes match this ranking and its filters." : "", mode === "acquisition" ? "Candidates are existing catalog volumes for possible additional copies. Recorded usage is not proven acquisition demand." : "", evidence.unavailable.length ? `Unavailable data: ${evidence.unavailable.join(", ")}.` : ""].filter(Boolean).join(" "),
  };
}
