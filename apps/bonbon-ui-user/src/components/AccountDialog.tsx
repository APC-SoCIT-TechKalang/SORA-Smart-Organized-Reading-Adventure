import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { ArrowLeftIcon, LockKeyholeIcon, XIcon } from 'lucide-react';
import { useGame } from '../contexts/GameContext';

export function AccountDialog({ mode, onClose, onSignedIn, title = 'Welcome back', description }: { mode: 'login' | null; onClose: () => void; onSignedIn?: () => void; title?: string; description?: string }) {
  const { signIn } = useGame();
  const dialogRef = useRef<HTMLElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('identity')).trim();
    const password = String(form.get('password'));
    const nextErrors: { email?: string; password?: string } = {};
    if (!email) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) nextErrors.email = 'Please enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    setFieldErrors(nextErrors);
    setError('');
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    const result = await signIn(email, password);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    onClose();
    onSignedIn?.();
  }

  useEffect(() => {
    setError('');
    setFieldErrors({});
    if (!mode) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const focusFrame = window.requestAnimationFrame(() => emailRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => { window.cancelAnimationFrame(focusFrame); document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previousOverflow; previouslyFocused?.focus({ preventScroll: true }); };
  }, [mode, onClose]);

  return createPortal(<AnimatePresence>{mode && <motion.div className="fixed inset-0 z-[100] flex items-end justify-center bg-umber/70 backdrop-blur-md sm:items-center sm:p-4" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reducedMotion ? { opacity: 1 } : { opacity: 0 }} onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <motion.section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="account-title" aria-describedby={description ? 'account-description' : undefined} className="relative max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-t-2xl border-2 border-gold bg-cream pb-[env(safe-area-inset-bottom)] shadow-[0_24px_80px_rgba(67,39,20,0.38)] sm:tb-cut-lg sm:max-h-[calc(100dvh-2rem)] sm:rounded-none sm:pb-0" initial={reducedMotion ? false : { y: 24, scale: .96 }} animate={{ y: 0, scale: 1 }} exit={reducedMotion ? { opacity: 1 } : { y: 18, scale: .97 }} transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 24 }}>
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-gold/40 bg-umber px-4 py-4 text-cream sm:px-6 sm:py-5"><div className="min-w-0"><p className="font-body text-[10px] font-800 uppercase tracking-[0.28em] text-sun">Tankobonbon account</p><h2 id="account-title" className="mt-1 font-display text-xl font-900 leading-tight sm:text-2xl">{title}</h2>{description && <p id="account-description" className="mt-2 text-sm leading-5 text-cream/80">{description}</p>}</div><button type="button" aria-label="Close sign-in dialog" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sun transition hover:bg-cream/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sun"><XIcon aria-hidden="true" className="h-5 w-5" /></button></div>
      <form onSubmit={submit} noValidate aria-busy={busy} className="space-y-5 px-4 py-5 sm:px-6 sm:py-6">
        <Field label="Email address" name="identity" type="email" placeholder="you@example.com" inputRef={emailRef} error={fieldErrors.email} onInput={() => setFieldErrors(current => ({ ...current, email: undefined }))} />
        <Field label="Password" name="password" type="password" placeholder="Enter your password" error={fieldErrors.password} onInput={() => setFieldErrors(current => ({ ...current, password: undefined }))} />
        <p className="text-xs leading-5 text-umber/55">Accounts are created by library staff.</p>
        {error && <p role="alert" className="tb-cut-sm border border-rust/35 bg-rust/10 px-3 py-2.5 text-sm leading-5 text-rust">{error}</p>}
        <button disabled={busy} type="submit" className="tb-cut-sm flex w-full items-center justify-center gap-2 bg-rust px-5 py-3 font-display text-sm font-800 uppercase tracking-[0.12em] text-cream transition hover:bg-umber disabled:cursor-wait disabled:opacity-70"><LockKeyholeIcon className={`h-4 w-4 ${busy ? 'animate-pulse' : ''}`} />{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" onClick={onClose} className="mx-auto flex min-h-11 items-center gap-1 px-3 font-body text-xs font-700 text-umber/65 hover:text-rust"><ArrowLeftIcon className="h-3 w-3" />Back</button>
      </form>
    </motion.section>
  </motion.div>}</AnimatePresence>, document.body);
}

function Field({ label, name, type = 'text', placeholder, inputRef, error, onInput }: { label: string; name: string; type?: string; placeholder: string; inputRef?: React.Ref<HTMLInputElement>; error?: string; onInput?: () => void }) {
  const errorId = `${name}-error`;
  return <label className="block"><span className="mb-1.5 block text-xs font-800 text-umber/70">{label}</span><input ref={inputRef} name={name} type={type} onInput={onInput} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} placeholder={placeholder} required className={`tb-input tb-cut-sm h-11 w-full px-3 text-sm placeholder:text-umber/35 ${error ? 'border-rust bg-rust/5' : ''}`} />{error && <span id={errorId} role="alert" className="mt-1.5 block text-xs font-700 text-rust">{error}</span>}</label>;
}
