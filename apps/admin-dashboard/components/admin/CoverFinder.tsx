"use client";
import { useState } from 'react';
import { database } from '../../lib/supabase';

export async function findEditionCovers(isbn: string): Promise<string[]> {
  const { data: { session } } = await database().auth.getSession();
  if (!session) throw new Error('Sign in as a librarian to find covers.');
  const response = await fetch('/api/catalog/lookup', { method: 'POST', headers: {
    'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`,
  }, body: JSON.stringify({ isbn, action: 'find-cover', useAi: false }) });
  const result = await response.json() as { coverCandidates?: string[]; error?: string };
  if (!response.ok) throw new Error(result.error || 'Cover search is temporarily unavailable.');
  return result.coverCandidates ?? [];
}

export function CoverFinder({ isbn, disabled, onSelect }: { isbn: string; disabled?: boolean; onSelect: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [urls, setUrls] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  async function search() {
    setBusy(true); setMessage(''); setUrls([]);
    try { const found = await findEditionCovers(isbn); setUrls(found); setMessage(found.length ? 'Choose the cover matching your physical edition.' : 'No usable cover found. Provide an image URL or upload this edition’s cover.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Cover search failed.'); }
    finally { setBusy(false); }
  }
  return <div className="my-3 min-w-0 text-xs text-[#765640]">
    <button type="button" disabled={disabled || busy || !isbn} onClick={() => void search()} className="min-h-10 rounded-lg border border-[#c98a45] px-3 font-bold disabled:opacity-50">{busy ? 'Finding covers…' : 'Find Cover'}</button>
    {message && <p role="status" className="mt-2">{message}</p>}
    <div className="mt-2 flex flex-wrap gap-2">{urls.map((url, index) => <button key={url} type="button" onClick={() => onSelect(url)} className="rounded-lg border border-[#dfc69f] bg-[#fffaf1] p-2"><img src={url} alt={`Edition cover option ${index + 1}`} referrerPolicy="no-referrer" className="h-28 w-20 object-contain" /><span className="mt-1 block">Use cover {index + 1}</span></button>)}</div>
  </div>;
}
