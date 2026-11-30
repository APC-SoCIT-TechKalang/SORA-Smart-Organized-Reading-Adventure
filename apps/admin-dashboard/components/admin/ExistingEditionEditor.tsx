"use client";
import { useState } from 'react';
import { database } from '../../lib/supabase';
import { projectBook, type ReplacementBook, type Book } from './dashboard-data';
import { EditBookCover } from './EditBookCover';
import { ConfirmRemoval } from './ConfirmRemoval';

export function ExistingEditionEditor({ bookId, onSaved }: { bookId: number; onSaved?: () => void }) {
  const [book, setBook] = useState<Book | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<((approved: boolean) => void) | null>(null);
  async function open() {
    setBusy(true); setError('');
    const result = await database().schema('sora_v2').from('books').select('*,authors(author_firstname,author_lastname),book_copies(copy_id,copy_status,barcode)').eq('book_id', bookId).single();
    setBusy(false);
    if (result.error) { setError('Could not load the edition. Check your staff session.'); return; }
    setBook(projectBook(result.data as unknown as ReplacementBook));
  }
  return <div className="my-3 rounded-xl border border-[#dfc69f] bg-[#fffaf1] p-3 text-xs text-[#765640]">
    <p>Changes to this edition’s metadata apply across the catalog. They do not add physical copies.</p>
    <button type="button" disabled={busy} onClick={() => void open()} className="mt-2 min-h-11 rounded-lg border border-[#c98a45] px-3 font-bold">{busy ? 'Loading edition…' : 'Edit shared edition metadata'}</button>
    {error && <p role="alert">{error}</p>}
    {book && <EditBookCover book={book} close={() => setBook(null)} run={async (action) => {
      const approved = await new Promise<boolean>(resolve => setConfirm(() => resolve));
      if (!approved) return false;
      const result = await action();
      if (result.error) { setError('Metadata update failed. Review the fields and try again.'); return false; }
      onSaved?.(); return true;
    }} />}
    {confirm && <ConfirmRemoval intent="restore" title="Update this shared edition?" name={book?.title} description="Save the edited bibliographic fields across Admin, Reader, and BON. Copies and reading history stay linked to this edition." confirmLabel="Save metadata" onClose={() => { confirm(false); setConfirm(null); }} onConfirm={() => { confirm(true); setConfirm(null); }} />}
  </div>;
}
