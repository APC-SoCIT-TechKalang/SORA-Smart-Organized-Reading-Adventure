import { useCallback, useEffect, useState } from 'react';
import { BookOpenIcon, LogInIcon } from 'lucide-react';
import { AccountDialog } from './components/AccountDialog';
import { AppShell } from './components/AppShell';
import { HeroReading } from './components/HeroReading';
import { GameProvider } from './contexts/GameContext';

export function ReaderGuestHome() {
  return <GameProvider><ReaderGuestContent /></GameProvider>;
}

function ReaderGuestContent() {
  const [authMode, setAuthMode] = useState<'login' | null>(null);
  const closeAuth = useCallback(() => { setAuthMode(null); window.dispatchEvent(new Event('tankobonbon:borrow-auth-cancelled')); }, []);

  useEffect(() => {
    const openSignIn = () => setAuthMode('login');
    window.addEventListener('tankobonbon:open-auth', openSignIn);
    return () => window.removeEventListener('tankobonbon:open-auth', openSignIn);
  }, []);

  return <>
    <div className="reader-world min-h-screen text-umber">
      <header className="relative z-20 border-b border-gold/30 bg-cream/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-3 py-2.5 min-[390px]:gap-3 min-[390px]:px-4 sm:px-6 sm:py-3">
          <a href="/" className="flex min-w-0 items-center gap-3" aria-label="Tankobonbon reader home">
            <span className="reader-brand-seal flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-11 sm:w-11"><BookOpenIcon aria-hidden="true" className="h-5 w-5" /></span>
            <span className="min-w-0"><strong className="block truncate font-display text-[15px] font-900 uppercase leading-tight min-[390px]:text-lg sm:text-2xl">Tankobonbon</strong><small className="block truncate text-[9px] font-800 uppercase tracking-normal text-gold min-[390px]:text-[10px] min-[390px]:tracking-[.14em]">S.O.R.A. Reading Adventure</small></span>
          </a>
          <nav aria-label="Reader access">
            <button type="button" onClick={() => setAuthMode('login')} aria-haspopup="dialog" className="reader-gold-button min-h-11 shrink-0 px-2.5 text-xs min-[390px]:px-4 min-[390px]:text-sm sm:px-5"><LogInIcon aria-hidden="true" className="h-4 w-4" />Sign In</button>
          </nav>
        </div>
      </header>
      <AppShell guest showGuestNavigation bonAutoPeek={false} catalogLayout="grid" guestHero={<HeroReading />} onRequestAuth={() => setAuthMode('login')} />
      <AccountDialog mode={authMode} onClose={closeAuth} onSignedIn={() => window.location.replace('/')} title="Welcome back, reader!" description="Sign in to continue your reading adventure." />
    </div>
  </>;
}
