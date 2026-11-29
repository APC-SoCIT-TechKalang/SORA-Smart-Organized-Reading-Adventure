import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarcodeIcon, BookOpenIcon, XIcon } from 'lucide-react';
import { useGame } from '../contexts/GameContext';
import { replacementApi, usesReplacementSchema } from '../lib/replacement-library';
import { errorMessage } from '../lib/supabase';
import './borrow-book-dialog.css';

const PENDING_BORROW = 'sora.reader.pending-borrow';
type ReadingState = {
  active: { session_status: string; borrow_date: string } | null;
  books?: unknown[];
  checked_in: boolean;
  staff: boolean;
  reservation: { seat_id: number; expires_at: string } | null;
};
type Account = { membership_type: string | null; membership_status: string; membership_expires_at: string | null; remaining_minutes: number };

export function BorrowBookDialog() {
  const { session, profile, volumes, refresh, section, setSection } = useGame();
  const [open, setOpen] = useState(false);
  const [volumeId, setVolumeId] = useState<string | null>(null);
  const [barcode, setBarcode] = useState('');
  const [reading, setReading] = useState<ReadingState | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const lock = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const target = volumeId ? volumes.find(volume => volume.id === volumeId) : null;

  const load = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [stateResult, accountResult] = await Promise.all([
        replacementApi().rpc('kiosk_reading_state'),
        replacementApi().from('users').select('membership_type,membership_status,membership_expires_at,remaining_minutes').eq('id', profile.user_id).single(),
      ]);
      if (stateResult.error) throw stateResult.error;
      if (accountResult.error) throw accountResult.error;
      setReading(stateResult.data as ReadingState);
      setAccount(accountResult.data as Account);
      setError('');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setLoading(false); }
  }, [profile]);

  const begin = useCallback((id: string | null = null) => {
    if (!usesReplacementSchema) return;
    if (!session) {
      sessionStorage.setItem(PENDING_BORROW, id ?? 'any');
      window.dispatchEvent(new Event('tankobonbon:open-auth'));
      return;
    }
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sessionStorage.removeItem(PENDING_BORROW);
    setVolumeId(id);
    setBarcode(''); setSuccess(''); setError(''); setReading(null); setAccount(null);
    setOpen(true);
  }, [session]);

  useEffect(() => {
    if (open && profile) void load();
  }, [open, profile, load]);

  useEffect(() => {
    const request = (event: Event) => begin((event as CustomEvent<{ volumeId?: string }>).detail?.volumeId ?? null);
    window.addEventListener('tankobonbon:borrow-book', request);
    return () => window.removeEventListener('tankobonbon:borrow-book', request);
  }, [begin]);
  useEffect(() => {
    const cancel = () => {
      const pending = sessionStorage.getItem(PENDING_BORROW);
      sessionStorage.removeItem(PENDING_BORROW);
      if (pending && pending !== 'any') window.setTimeout(() => window.dispatchEvent(new CustomEvent('tankobonbon:open-volume', { detail: { volumeId: pending } })), 0);
    };
    window.addEventListener('tankobonbon:borrow-auth-cancelled', cancel);
    return () => window.removeEventListener('tankobonbon:borrow-auth-cancelled', cancel);
  }, []);
  useEffect(() => {
    if (!session || !usesReplacementSchema || section === 'guide') return;
    const pending = sessionStorage.getItem(PENDING_BORROW);
    if (pending) {
      setSection('catalog');
      begin(pending === 'any' ? null : pending);
    }
  }, [session, section, begin, setSection]);
  useEffect(() => {
    const seatConfirmed = () => {
      const pending = sessionStorage.getItem(PENDING_BORROW);
      if (!pending) return;
      setSection('catalog');
      begin(pending === 'any' ? null : pending);
    };
    window.addEventListener('tankobonbon:seat-confirmed', seatConfirmed);
    return () => window.removeEventListener('tankobonbon:seat-confirmed', seatConfirmed);
  }, [begin, setSection]);

  const close = () => { if (lock.current) return; setOpen(false); setError(''); sessionStorage.removeItem(PENDING_BORROW); triggerRef.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => (inputRef.current && !inputRef.current.disabled ? inputRef.current : dialogRef.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true }), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]')];
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onKey); document.body.style.overflow = previousOverflow; };
  }, [open]);
  useEffect(() => {
    if (open && profile && !loading) inputRef.current?.focus({ preventScroll: true });
  }, [open, profile, loading]);

  const chooseSeat = () => {
    sessionStorage.setItem(PENDING_BORROW, volumeId ?? 'any');
    setOpen(false);
    setSection('guide');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lock.current || !profile) return;
    const scan = barcode.trim();
    if (!scan) { setError('Scan or enter a book barcode.'); inputRef.current?.focus(); return; }
    if (volumeId && !target) { setError('The selected volume is still loading. Please try again.'); return; }
    lock.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      // Fresh state on every scan prevents stale seat holds and book counts.
      const [stateResult, accountResult] = await Promise.all([
        replacementApi().rpc('kiosk_reading_state'),
        replacementApi().from('users').select('membership_type,membership_status,membership_expires_at,remaining_minutes').eq('id', profile.user_id).single(),
      ]);
      if (stateResult.error) throw stateResult.error;
      if (accountResult.error) throw accountResult.error;
      const state = stateResult.data as ReadingState;
      const member = accountResult.data as Account;
      setReading(state); setAccount(member);
      if (state.staff) throw new Error('Sign in with a reader account to borrow a book.');
      if (!state.checked_in) throw new Error('Ask a librarian to approve your check-in first.');
      if (member.membership_status !== 'ACTIVE' || !member.membership_expires_at || new Date(member.membership_expires_at).getTime() <= Date.now()) throw new Error('An active, unexpired membership is required. Ask library staff for help.');
      const elapsedReadingSeconds = state.active?.session_status === 'READING' ? Math.max(0, (Date.now() - new Date(state.active.borrow_date).getTime()) / 1000) : 0;
      if (member.membership_type !== 'Guild Adventurer' && member.remaining_minutes * 60 - elapsedReadingSeconds <= 0) throw new Error('You have no reading minutes remaining. Ask staff to add reading time.');
      if (state.active?.session_status === 'CHECKOUT PENDING') throw new Error('Complete checkout before borrowing another book.');
      if ((state.books?.length ?? 0) >= 3) throw new Error('You can have a maximum of three books at one time. Return one before borrowing another.');
      const hasSeat = !!state.active || (!!state.reservation && new Date(state.reservation.expires_at).getTime() > Date.now());
      if (!hasSeat) throw new Error('Choose and confirm an available seat before borrowing.');
      if (target) {
        const copy = await replacementApi().from('book_copies').select('book_id').eq('barcode', scan).maybeSingle();
        if (copy.error) throw copy.error;
        const normalized = (value: string) => value.replace(/[^0-9Xx]/g, '').toUpperCase();
        const isbnMatches = !copy.data && !!target.isbn && normalized(scan) !== '' && normalized(scan) === normalized(target.isbn);
        if (String(copy.data?.book_id ?? '') !== target.id && !isbnMatches) throw new Error(`This barcode does not match ${target.title}. Scan the selected volume or close this dialog to borrow a different book.`);
      }
      const result = await replacementApi().rpc('kiosk_scan_book', { p_barcode: scan, p_seat_id: state.active ? null : state.reservation?.seat_id }) as { data: { error?: string; title?: string; session_id?: number } | null; error: Error | null };
      if (result.error) throw result.error;
      if (result.data?.error) throw new Error(result.data.error);
      if (!result.data?.session_id) throw new Error('The book scan did not start a reading session. Please try again.');
      setBarcode('');
      setSuccess(`${result.data?.title ?? 'Book'} ${state.active ? 'was added to your reading session.' : 'started your reading session.'}`);
      void refresh().catch(() => undefined);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { lock.current = false; setBusy(false); }
  };

  if (!open || !usesReplacementSchema) return null;
  const seatNeeded = !!reading && !reading.active && (!reading.reservation || new Date(reading.reservation.expires_at).getTime() <= Date.now());
  return createPortal(<div className="borrow-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="borrow-title" aria-describedby="borrow-description" className="borrow-dialog">
      <header className="borrow-header"><span className="borrow-icon"><BarcodeIcon aria-hidden="true" /></span><div><p>Book borrowing</p><h2 id="borrow-title">Borrow a book</h2></div><button type="button" onClick={close} aria-label="Close borrowing dialog" className="borrow-close"><XIcon aria-hidden="true" /></button></header>
      <div className="borrow-body">
        <p id="borrow-description">Scan the barcode of your physical book to start your reading session.</p>
        {target && <div className="borrow-selected"><BookOpenIcon aria-hidden="true" /><span><small>Selected volume</small><strong>{target.title}</strong></span></div>}
        {loading && <p role="status" className="borrow-note">Checking your visit and reading time…</p>}
        {!loading && reading && <div className="borrow-status"><span>{reading.active ? 'Reading session active' : seatNeeded ? 'Seat needed' : 'Seat reserved'}</span><strong>{reading.active ? `${reading.books?.length ?? 0} of 3 books` : seatNeeded ? 'Choose a seat first' : 'Ready to borrow'}</strong></div>}
        {account && <p className="borrow-note">Reading time: {account.membership_type === 'Guild Adventurer' ? 'Unlimited' : (() => { const seconds = Math.max(0, account.remaining_minutes * 60 - (reading?.active?.session_status === 'READING' ? Math.max(0, (Date.now() - new Date(reading.active.borrow_date).getTime()) / 1000) : 0)); const minutes = Math.ceil(seconds / 60); return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min remaining` : `${minutes} min remaining`; })()}</p>}
        {error && <p role="alert" className="borrow-error">{error}</p>}
        {success ? <p role="status" className="borrow-success">{success}</p> : <form onSubmit={event => void submit(event)}>
          <label htmlFor="borrow-barcode">Book ISBN or copy barcode</label><input id="borrow-barcode" ref={inputRef} className="tb-input" value={barcode} onChange={event => setBarcode(event.target.value)} autoComplete="off" maxLength={100} placeholder="Scan or enter barcode" disabled={busy || loading || !profile} />
          <p className="borrow-note">Use a barcode scanner or enter the barcode manually. Press Enter to borrow.</p>
          <button type="submit" disabled={busy || loading || !profile || !reading || !barcode.trim() || seatNeeded || (!!volumeId && !target)} className="tb-button-primary borrow-submit"><BarcodeIcon aria-hidden="true" />{busy ? 'Checking book…' : 'Borrow & Start Reading'}</button>
        </form>}
        {seatNeeded && <button type="button" onClick={chooseSeat} className="tb-button-secondary borrow-seat">Select a Seat</button>}
        <button type="button" onClick={close} className="borrow-continue">{success ? 'Done' : 'Continue Browsing'}</button>
      </div>
    </section>
  </div>, document.body);
}
