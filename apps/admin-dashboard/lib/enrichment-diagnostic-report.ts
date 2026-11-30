const fields = new Set(['title', 'author', 'contributors', 'original_title', 'romanized_title', 'alternative_titles', 'series_name', 'volume_number', 'publisher', 'imprint', 'publication_date', 'book_type', 'format', 'binding', 'age_rating', 'genres', 'themes', 'demographic', 'description', 'cover_image_url']);
const statuses = new Set(['not_requested', 'cache', 'shared', 'busy', 'unconfigured', 'provider_error', 'completed']);
const reasons = new Set(['invalid_shape', 'unrequested_field', 'unknown_evidence', 'quote_mismatch', 'unsupported_value', 'response_limit']);
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const names = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && fields.has(item)))].slice(0, 24) : [];

/** Explicit allowlist shared by server response, UI and export. Never spread diagnostics. */
export function sanitizeEnrichmentReport(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (!statuses.has(String(item.status))) return null;
  const usage = item.usage && typeof item.usage === 'object' ? item.usage as Record<string, unknown> : {};
  const rejected = item.rejectionReasons && typeof item.rejectionReasons === 'object' ? item.rejectionReasons as Record<string, unknown> : {};
  const model = typeof item.model === 'string' && !item.model.startsWith('sk-') && /^[a-z0-9._-]{1,50}\/[a-z0-9._:-]{1,100}$/i.test(item.model) ? item.model : null;
  return {
    status: String(item.status), invoked: item.invoked === true,
    provider: item.provider === 'OpenRouter' || item.provider === 'Gemini' ? item.provider : null, model,
    requestedFields: names(item.requestedFields), appliedFields: names(item.appliedFields), manualReview: names(item.manualReview),
    submitted: number(item.submitted), accepted: number(item.accepted), rejected: number(item.rejected),
    rejectionReasons: Object.fromEntries([...reasons].filter(reason => number(rejected[reason]) !== null).map(reason => [reason, number(rejected[reason])])),
    latencyMs: number(item.latencyMs), lookupMs: number(item.lookupMs), httpStatus: number(item.httpStatus),
    inputTokens: number(usage.prompt_tokens ?? usage.promptTokenCount ?? item.inputTokens), outputTokens: number(usage.completion_tokens ?? usage.candidatesTokenCount ?? item.outputTokens),
    costUsd: number(usage.cost ?? item.costUsd), seriesReused: item.seriesReused === true,
    isbn: typeof item.isbn === 'string' && /^\d{13}$/.test(item.isbn) ? item.isbn : null,
  };
}
export type EnrichmentReport = NonNullable<ReturnType<typeof sanitizeEnrichmentReport>>;

export function diagnosticPanelEnabled(environment: Record<string, string | undefined>) {
  return environment.VERCEL_ENV === 'preview' || (environment.VERCEL_ENV !== 'production' && environment.NODE_ENV !== 'production' && environment.CATALOG_DIAGNOSTICS === '1');
}
