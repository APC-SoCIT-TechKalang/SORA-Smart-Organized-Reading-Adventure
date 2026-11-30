import { createClient } from '@supabase/supabase-js';
import { authenticatedJsonRequest } from './authenticated-request';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const supabase = url && key ? createClient(url, key) : null;
export const usesReplacementSchema = process.env.NEXT_PUBLIC_SORA_SCHEMA !== 'public';
export const setupMessage = 'Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in apps/admin-dashboard/.env.local and restart.';
export function database() {
  if (!supabase) throw new Error(setupMessage);
  return supabase;
}
let refreshingStaffSession: Promise<string> | null = null;
export function staffLookup(body: unknown) {
  return authenticatedJsonRequest('/api/catalog/lookup', body, async refresh => {
    if (refresh) {
      if (!refreshingStaffSession) refreshingStaffSession = database().auth.refreshSession().then(({ data, error }) => {
        if (error || !data.session) throw new Error('Please sign in again to continue. Keep a copy of your queued ISBNs.');
        return data.session.access_token;
      }).finally(() => { refreshingStaffSession = null; });
      return refreshingStaffSession;
    }
    const { data, error } = await database().auth.getSession();
    if (error || !data.session) throw new Error('Please sign in again to continue. Keep a copy of your queued ISBNs.');
    return data.session.access_token;
  });
}
export function errorMessage(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Request failed. Please try again.';
}
export async function readRows<T>(table: string, columns: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await database().from(table).select(columns).order(order).range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data as unknown as T[]));
    if (data.length < 500) return rows;
  }
}

export async function readReplacementRows<T>(table: string, columns: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await database().schema('sora_v2').from(table).select(columns).order(order).range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data as unknown as T[]));
    if (data.length < 500) return rows;
  }
}
