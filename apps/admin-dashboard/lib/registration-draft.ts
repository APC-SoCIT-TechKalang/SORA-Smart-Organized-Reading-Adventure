import { emptyBulkRow, type BulkBookRow } from '../components/admin/book-batch.ts';

export type RegistrationDraft = { rows: BulkBookRow[]; requestIds: string[] };
const uuid = /^[0-9a-f-]{36}$/i;

// Store catalog fields only. Never serialize the auth session or arbitrary response objects.
export function encodeRegistrationDraft(draft: RegistrationDraft, now = Date.now()) {
  return JSON.stringify({ version: 1, savedAt: now, ...draft });
}

export function decodeRegistrationDraft(raw: string | null, now = Date.now()): RegistrationDraft | null {
  if (!raw || raw.length > 6_000_000) return null;
  try {
    const value = JSON.parse(raw);
    if (value.version !== 1 || typeof value.savedAt !== 'number' || now - value.savedAt > 86400000 || value.savedAt > now
      || !Array.isArray(value.rows) || value.rows.length > 5000 || !Array.isArray(value.requestIds)) return null;
    const rows = value.rows.map((item: Record<string, unknown>) => {
      if (!item || typeof item !== 'object' || typeof item.isbn !== 'string' || !Number.isInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 100) throw new Error('Invalid draft');
      const row = emptyBulkRow();
      for (const key of Object.keys(row) as (keyof BulkBookRow)[]) {
        if (typeof row[key] === 'string' && typeof item[key] === 'string') Object.assign(row, { [key]: item[key] });
      }
      row.quantity = Number(item.quantity);
      for (const key of ['queueId', 'cover_image_url', 'condition_notes', 'acquisition_date'] as const) if (typeof item[key] === 'string') row[key] = item[key];
      for (const key of ['archived', 'reviewed', 'metadataValidated', 'unsupportedAgeRating'] as const) if (typeof item[key] === 'boolean') row[key] = item[key];
      if (Array.isArray(item.editedFields)) row.editedFields = item.editedFields.filter((key): key is string => typeof key === 'string' && Object.hasOwn(row, key));
      for (const key of ['coverCandidates', 'reviewReasons'] as const) if (Array.isArray(item[key]) && item[key].every(v => typeof v === 'string')) row[key] = item[key];
      if (Number.isInteger(item.existingBookId) && Number(item.existingBookId) > 0) row.existingBookId = Number(item.existingBookId);
      return row;
    });
    return { rows, requestIds: value.requestIds.filter((id: unknown): id is string => typeof id === 'string' && uuid.test(id)).slice(0, 50) };
  } catch { return null; }
}
