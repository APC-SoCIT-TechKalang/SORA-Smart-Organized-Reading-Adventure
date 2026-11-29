import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { LogOutIcon, UserRoundIcon, XIcon } from 'lucide-react';
import { useGame } from '../contexts/GameContext';

export function ManageAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, profile, saveProfile, signOut, busy } = useGame();
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUsername(profile?.username ?? '');
    setMessage('');
    setError('');
  }, [open, profile?.username]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || busy) return;
    setMessage('');
    setError('');
    if (!username.trim() || username.trim().length > 100) {
      setError('Use a username between 1 and 100 characters.');
      return;
    }
    setSaving(true);
    try {
      if (await saveProfile({ username })) setMessage('Username saved.');
      else setError('Username could not be saved. Check the notification and try again.');
    } finally { setSaving(false); }
  }

  if (!open || !session) return null;
  return createPortal(
    <motion.div className="fixed inset-0 z-[100] flex items-end justify-center bg-umber/75 backdrop-blur-md sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <motion.section role="dialog" aria-modal="true" aria-labelledby="manage-account-title" className="relative max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-t-2xl border-2 border-gold bg-cream pb-[env(safe-area-inset-bottom)] shadow-[0_24px_80px_rgba(67,39,20,.38)] sm:tb-cut-lg sm:rounded-none sm:pb-0" initial={{ y: 24, scale: .97 }} animate={{ y: 0, scale: 1 }}>
        <header className="flex items-start justify-between gap-4 border-b border-gold/40 bg-umber px-5 py-5 text-cream sm:px-6">
          <div><p className="text-[10px] font-800 uppercase tracking-[.28em] text-sun">Tankobonbon account</p><h2 id="manage-account-title" className="mt-1 font-display text-2xl font-900 uppercase">Manage account</h2><p className="mt-2 text-xs text-sand/70">Choose the username displayed on your reader screen.</p></div>
          <button type="button" aria-label="Close manage account" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-sun hover:bg-cream/10"><XIcon /></button>
        </header>
        <div className="space-y-5 p-5 sm:p-6">
          <form onSubmit={submit} aria-busy={saving} className="tb-ornate-panel tb-cut-sm p-5">
            <h3 className="flex items-center gap-2 font-display text-base font-800 uppercase tracking-[.08em]"><UserRoundIcon className="h-4 w-4 text-gold" />Username</h3>
            <label className="mt-4 block text-xs font-800 text-umber/70">Username<input autoFocus name="username" autoComplete="username" required maxLength={100} value={username} disabled={saving || busy} onChange={event => { setUsername(event.target.value); setMessage(''); setError(''); }} className="tb-input tb-cut-sm mt-1.5 h-11 w-full px-3 text-sm" /></label>
            <p className="mt-3 text-xs leading-5 text-umber/60">Library staff manage your personal information and membership.</p>
            {error && <p role="alert" className="mt-3 text-xs font-700 text-rust">{error}</p>}
            {message && <p role="status" className="mt-3 text-xs font-700 text-emerald-700">{message}</p>}
            <button type="submit" disabled={saving || busy || !username.trim()} className="tb-button-primary tb-cut-sm mt-4 min-h-11 px-4 font-display text-xs uppercase tracking-[.1em]">{saving ? 'Saving…' : 'Save username'}</button>
          </form>
          <button type="button" disabled={busy || saving} onClick={() => void signOut()} className="tb-button-secondary tb-cut-sm min-h-11 w-full px-4 font-display text-xs uppercase tracking-[.11em] text-rust"><LogOutIcon className="h-4 w-4" />Sign out</button>
        </div>
      </motion.section>
    </motion.div>, document.body);
}
