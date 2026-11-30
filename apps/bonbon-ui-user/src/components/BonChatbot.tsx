import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircleIcon, MoreHorizontalIcon, SendIcon, XIcon } from 'lucide-react';
import type { BonMessage, BonWidget, SectionId } from '../types/library';
import { useGame } from '../contexts/GameContext';
import { updateRecommendationState, type RecommendationState } from '../lib/bon-recommendations';
import { supabase } from '../lib/supabase';
import { usesReplacementSchema } from '../lib/replacement-library';
import { readBonPayload } from '../lib/bon-response';
import { BonRichText } from './BonRichText';


// Pixel-art BON cutout with a transparent background.
const BON_ART = "/bon-pixel.png";
const BON_BLINK = "/bon-blink.png";
const BON_EXCITED_FRAMES = ["/bon-excited-1.png", "/bon-excited-2.png"];
// Use the same BON artwork for the chat profile so the pet and chat identity
// always stay visually consistent.
const BON_AVATAR = BON_ART;

const EASE = [0.23, 1, 0.32, 1] as const;

interface Suggestion {
  label: string;
}

const DEFAULT_SUGGESTIONS: Suggestion[] = [
  { label: 'Recommend my next read' },
  { label: 'What books are available?' },
  { label: 'How is my quest going?' },
  { label: 'Show my reading progress' },
];


interface BonChatbotProps {
  /** When true BON leans out on her own; otherwise she stays tucked behind the edge. */
  autoPeek?: boolean;
}

export function BonChatbot({ autoPeek = true }: BonChatbotProps) {
  const { section, setSection, session, profile, borrowed, rank, rankPoints, coins, streak, nextRank, rewards, volumeById, volumes, commissions, logs, claimed, enrolled, refresh } = useGame();
  const [peeking, setPeeking] = useState(autoPeek);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [excitedFrame, setExcitedFrame] = useState(0);
  const showBonSparkles = false;
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>(DEFAULT_SUGGESTIONS);
  const [messages, setMessages] = useState<BonMessage[]>([
  {
    id: 'bon-hello',
    from: 'bon',
    text: 'Hi! I am BON, your Tankobonbon reading guide. Ask me about books, your account, progress, quests, or rewards.'
  }]
  );
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileHeight, setMobileHeight] = useState<number | null>(null);
  const [mobileTop, setMobileTop] = useState(0);
  const [navHeight, setNavHeight] = useState(60);
  const shouldFollow = useRef(true);
  const hoverIntentTimer = useRef<number | null>(null);
  const preferencesRef = useRef<RecommendationState>({ constraints: [], seenIds: [] });
  const lastRecommendationTitles = useRef<string[]>([]);
  const lastRecommendationIds = useRef<string[]>([]);

  // Keep the launcher clear of the actual bottom navigation height.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.reader-tabbar');
    if (!nav) return;
    const update = () => setNavHeight(nav.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  // Lock the page behind the mobile chat, and return focus to its launcher.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    const launcher = launcherRef.current;
    if (window.matchMedia('(max-width: 1023px)').matches) document.body.style.overflow = 'hidden';
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onEscape);
    if (window.matchMedia('(min-width: 1024px)').matches) inputRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onEscape);
      launcher?.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const update = () => {
      setMobileHeight(viewport.height);
      setMobileTop(viewport.offsetTop);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      setMobileHeight(null);
    };
  }, [open]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  // Include books registered since the reader first opened the app.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setCatalogRefreshing(true);
    void refresh().catch(() => undefined).finally(() => { if (active) setCatalogRefreshing(false); });
    return () => { active = false; };
  }, [open, refresh]);

  useEffect(() => {
    if (!autoPeek) {
      setPeeking(false);
      return;
    }
    const timer = window.setTimeout(() => setPeeking(true), 900);
    return () => window.clearTimeout(timer);
  }, [autoPeek]);

  useEffect(() => {
    const openChat = () => { setPeeking(true); setOpen(true); };
    window.addEventListener('tankobonbon:open-chat', openChat);
    return () => window.removeEventListener('tankobonbon:open-chat', openChat);
  }, []);

  // BON blinks occasionally while idle, then switches to a two-frame excited
  // loop while hovered or keyboard-focused.
  useEffect(() => {
    if (hovered) {
      setBlinking(false);
      return;
    }

    let blinkTimer: number;
    let closeTimer: number;

    const scheduleBlink = () => {
      blinkTimer = window.setTimeout(() => {
        setBlinking(true);
        closeTimer = window.setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 180);
      }, 3800);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(blinkTimer);
      window.clearTimeout(closeTimer);
    };
  }, [hovered]);

  useEffect(() => {
    if (!hovered) {
      setExcitedFrame(0);
      return;
    }

    const timer = window.setInterval(() => {
      setExcitedFrame((frame) => (frame + 1) % BON_EXCITED_FRAMES.length);
    }, 420);

    return () => window.clearInterval(timer);
  }, [hovered]);

  function beginHover() {
    if (hoverIntentTimer.current !== null) {
      window.clearTimeout(hoverIntentTimer.current);
    }
    hoverIntentTimer.current = window.setTimeout(() => setHovered(true), 180);
  }

  function endHover() {
    if (hoverIntentTimer.current !== null) {
      window.clearTimeout(hoverIntentTimer.current);
      hoverIntentTimer.current = null;
    }
    setHovered(false);
  }

  useEffect(() => {
    if (logRef.current && shouldFollow.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, open, thinking]);

  function resetConversation() {
    preferencesRef.current = { constraints: [], seenIds: [] };
    lastRecommendationIds.current = [];
    lastRecommendationTitles.current = [];
    setSuggestions(DEFAULT_SUGGESTIONS);
    setMenuOpen(false);
    setDraft('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    setMessages([{ id: `bon-hello-${crypto.randomUUID()}`, from: 'bon', text: 'Hi! Tell me what you feel like reading, or ask about your library account.' }]);
    shouldFollow.current = true;
  }

  function addBonReply(response: string, go?: SectionId, recommendations?: BonMessage['recommendations'], widgets?: BonWidget[]) {
    setMessages((current) => [
      ...current,
      { id: `b-${crypto.randomUUID()}`, from: 'bon', text: response, recommendations, widgets },
    ]);
    if (go) {
      window.setTimeout(() => setSection(go), 320);
    }
  }

  function fallbackAnswer(reason?: string) {
    addBonReply(reason === 'BON is not configured yet.'
      ? 'BON’s AI service is not configured yet. I can still answer catalog, progress, quest, and reward questions from the data available to me.'
      : reason && !/connection|request failed|failed to fetch|unexpected token|not valid json|server error/i.test(reason)
        ? reason
        : 'Looks like my library connection is taking a moment. Try asking me again.');
  }

  async function askBon(text: string) {
    const trimmed = text.trim().slice(0, 500);
    if (!trimmed || thinking || catalogRefreshing) return;
    if (/^(reset|start over|reset book preferences)$/i.test(trimmed)) {
      preferencesRef.current = { constraints: [], seenIds: [] };
      lastRecommendationIds.current = [];
      lastRecommendationTitles.current = [];
      setDraft('');
      setSuggestions(DEFAULT_SUGGESTIONS);
      addBonReply('Book preferences cleared. Tell me what you feel like reading.');
      return;
    }
    const recentHistory = messages.slice(-6).map((message) => ({
      role: message.from === 'bon' ? 'assistant' : 'user',
      content: message.text.slice(0, 300),
    }));
    const isRecommendation = /recommend|read next|suggest|find|something|looking for|i want|i liked|enjoy|more like|show more|remove |darker|lighter|which of those|only available|manga|novel|funny|family|cooking|short|mystery|fantasy|romance|available|love triangle|female|women|clever|adult characters|violent|completed|similar|sports|cozy|protagonist|main character|intelligent|smart|genius|lazy|laid[ -]?back|strategic/i.test(trimmed);
    const nextPreferences = isRecommendation ? updateRecommendationState(trimmed, preferencesRef.current, [
      ...lastRecommendationTitles.current,
      ...volumes.map(volume => volume.title),
      ...volumes.map(volume => volume.seriesName || volume.title.replace(/(?:,?\s+(?:vol(?:ume)?\.?|#)\s*\d+|\s+\d+)$/i, '')),
    ]) : preferencesRef.current;
    if (isRecommendation) preferencesRef.current = nextPreferences;
    setMessages((current) => [...current, { id: `u-${crypto.randomUUID()}`, from: 'user', text: trimmed }]);
    setDraft('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    setThinking(true);
    try {
      const response = await fetch('/api/bon-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          message: trimmed,
          history: recentHistory,
          context: {
            section,
            signedIn: Boolean(session),
            userName: profile ? `${profile.first_name} ${profile.last_name}`.trim() : undefined,
            rank,
            points: rankPoints,
            streak,
            nextRank: nextRank?.name,
            pointsToNext: nextRank ? Math.max(0, nextRank.pointsRequired - rankPoints) : 0,
            booksCompleted: logs.filter((log) => Boolean(log.returned_at)).length,
            activeReading: borrowed.flatMap((item) => {
              const volume = volumeById(item.volumeId);
              const log = logs.find((entry) => String(entry.book_id) === item.volumeId && !entry.returned_at);
              return volume ? [{ id: volume.id, title: volume.title, minutes: log?.total_reading_minutes ?? 0, status: 'reading' }] : [];
            }),
            readingHistory: logs.filter((log) => Boolean(log.returned_at)).slice(-12).flatMap((log) => {
              const volume = volumeById(String(log.book_id));
              return volume ? [{ title: volume.title, genre: volume.genre }] : [];
            }),
            quests: commissions.filter((quest) => enrolled.includes(quest.id)).map((quest) => ({
              id: quest.id,
              name: quest.name,
              detail: quest.detail,
              points: quest.coins,
              status: quest.progress === 100 ? 'completed' : 'active',
              currentValue: quest.currentValue,
              targetValue: quest.targetValue,
            })),
            availableRewards: commissions.filter((quest) => quest.progress === 100 && !claimed.includes(quest.id)).map((quest) => ({
              id: quest.id,
              name: quest.name,
              detail: quest.detail,
              points: quest.coins,
              status: 'ready to claim',
            })),
            rewards: rewards.map((reward) => ({ id: String(reward.reward_id), name: reward.reward_name, points: reward.points_cost, available: reward.is_available && coins >= reward.points_cost })),
            catalogSummary: {
              totalTitles: volumes.length,
              availableTitles: volumes.filter((volume) => volume.copies > 0).length,
              availabilityPending: volumes.filter((volume) => volume.copies <= 0).length,
            },
            ...(isRecommendation ? { recommendationState: nextPreferences } : {}),
          },
        }),
      });
      const payload = await readBonPayload(response);
      const destination = typeof payload.navigateTo === 'string' && ['archive', 'catalog', 'shelf', 'commissions', 'guide'].includes(payload.navigateTo)
        ? payload.navigateTo as SectionId
        : undefined;
      let recommendations: NonNullable<BonMessage['recommendations']> = Array.isArray(payload.recommendations) ? payload.recommendations.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const value = item as Record<string, unknown>;
        const volumeId = typeof value.id === 'string' ? value.id : '';
        const reason = typeof value.reason === 'string' ? value.reason.trim().slice(0, 350) : '';
        return volumeId && reason && volumes.some((volume) => volume.id === volumeId) ? [{ volumeId, reason }] : [];
      }).slice(0, 5) : [];
      if (isRecommendation) {
        preferencesRef.current = { ...nextPreferences, seenIds: [...nextPreferences.seenIds, ...recommendations.map(item => item.volumeId)].slice(-20) };
        lastRecommendationTitles.current = recommendations.flatMap(item => {
          const volume = volumes.find(candidate => candidate.id === item.volumeId);
          return volume ? [volume.seriesName || volume.title] : [];
        });
        lastRecommendationIds.current = recommendations.map(item => item.volumeId);
      }
      // One fresh batch read checks the displayed copies after the answer is chosen.
      // Guests and failed reads get an unknown state rather than a stale promise.
      if (recommendations.length && session && supabase) {
        try {
          const ids = recommendations.map(item => item.volumeId);
          const query = usesReplacementSchema
            ? supabase.schema('sora_v2').from('book_copies').select('book_id,copy_status').in('book_id', ids)
            : supabase.from('book_copies').select('book_id,status').in('book_id', ids);
          const { data, error } = await query;
          if (error) throw error;
          const available = new Map<string, number>(ids.map(id => [id, 0]));
          for (const copy of data ?? []) {
            const row = copy as Record<string, unknown>;
            if ((usesReplacementSchema ? row.copy_status === 'In-Shelf' : row.status === 'available')) {
              const id = String(row.book_id);
              available.set(id, (available.get(id) ?? 0) + 1);
            }
          }
          recommendations = recommendations.map(item => ({ ...item, availableCopies: available.get(item.volumeId) ?? null }));
        } catch {
          recommendations = recommendations.map(item => ({ ...item, availableCopies: null }));
        }
      } else {
        recommendations = recommendations.map(item => ({ ...item, availableCopies: null }));
      }
      const widgets = Array.isArray(payload.widgets) ? payload.widgets.filter((widget): widget is BonWidget => Boolean(widget && typeof widget === 'object' && typeof (widget as Record<string, unknown>).type === 'string')).slice(0, 4) : [];
      addBonReply(payload.message, destination, recommendations, widgets);
      if (Array.isArray(payload.suggestions)) {
        const next = payload.suggestions
          .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
          .slice(0, 3)
          .map((label) => ({ label }));
        setSuggestions(next);
      }
    } catch (error) {
      fallbackAnswer(error instanceof Error ? error.message : undefined);
    } finally {
      setThinking(false);
    }
  }

  return (
    <div className="bon-chat-root pointer-events-none fixed inset-x-0 right-0 z-50 flex items-end justify-end lg:bottom-4 lg:z-40" style={{ '--bon-nav-height': `${navHeight}px` } as CSSProperties}>
      <AnimatePresence>
        {open ?
        <motion.div
          key="panel"
          initial={{ opacity: 0, x: 60, y: 24 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={{ opacity: 0, x: 60, y: 24 }}
          transition={{ duration: 0.32, ease: EASE }}
          style={mobileHeight ? { '--bon-viewport-height': `${mobileHeight}px`, '--bon-viewport-top': `${mobileTop}px` } as CSSProperties : undefined}
          className="bon-chat-panel pointer-events-auto flex origin-bottom-right flex-col overflow-hidden border border-gold"
          role="dialog"
          aria-label="Ask Bon, your AI library assistant" aria-modal="true">
          
            <div className="bon-chat-header flex items-center gap-3 border-b border-gold/40 bg-umber px-4 py-3">
              <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[14px] border-2 border-sun bg-sand p-0.5 shadow-[0_2px_0_rgba(84,56,34,0.2)]">
                <img
                src={BON_AVATAR}
                alt="BON profile"
                className="h-full w-full scale-[3.2] object-cover object-[50%_17%]" />
              
                <span
                aria-hidden="true"
                className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full border-2 border-umber bg-emerald-400 shadow-[0_0_0_1px_rgba(255,221,116,0.6)]" />
              </span>
              <span className="min-w-0">
                <span className="block font-display text-[13px] font-700 uppercase tracking-[0.16em] text-sand">
                  Ask Bon
                </span>
                <span className="block font-body text-[11px] font-600 text-sand/70">
                  Your AI Library Assistant
                </span>
              </span>
              <div ref={menuRef} className="relative ml-auto">
                <button type="button" aria-label="BON conversation options" aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen(value => !value)} className="flex h-11 w-11 items-center justify-center rounded-full text-sand focus-visible:outline focus-visible:outline-2 focus-visible:outline-sun"><MoreHorizontalIcon className="h-5 w-5" /></button>
                {menuOpen ? <div role="menu" className="absolute right-0 top-12 z-20 w-52 rounded-xl border border-gold bg-cream p-1.5 font-body text-sm text-umber shadow-xl">
                  <button role="menuitem" type="button" disabled={thinking || catalogRefreshing} onClick={resetConversation} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-parch/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rust disabled:opacity-50">New conversation</button>
                  <button role="menuitem" type="button" disabled={thinking || catalogRefreshing} onClick={() => { preferencesRef.current = { constraints: [], seenIds: [] }; lastRecommendationIds.current = []; lastRecommendationTitles.current = []; setSuggestions(DEFAULT_SUGGESTIONS); setMenuOpen(false); addBonReply('Book preferences cleared. What would you like to read?'); }} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-parch/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rust disabled:opacity-50">Reset book preferences</button>
                </div> : null}
              </div>
              <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sand/70 transition-all duration-150 ease-out hover:bg-sand/10 hover:text-sun"
              aria-label="Close chat with BON">
              
                <XIcon aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <div
            ref={logRef}
            onScroll={(event) => { const element = event.currentTarget; shouldFollow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}
            className="bon-chat-log tb-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
            
              <div className="flex shrink-0 items-center gap-2 pb-1">
                <span className="font-body text-[9px] font-800 uppercase tracking-[0.2em] text-rust/65">
                  Live archive
                </span>
                <span aria-hidden="true" className="h-px flex-1 bg-gold/30" />
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.12)]" />
              </div>

              {messages.map((message) =>
            <div key={message.id} className={`flex shrink-0 flex-col gap-2 ${message.from === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`w-fit max-w-[86%] shrink-0 px-3.5 py-2.5 font-body text-[13px] font-600 leading-relaxed shadow-sm sm:text-sm ${
              message.from === 'bon' ?
              'tb-cut-sm rounded-2xl rounded-tl-sm border border-gold/45 bg-parch/40 text-umber' :
              'ml-auto rounded-2xl rounded-br-sm border border-gold bg-rust text-sand'}`
              }>
              
                  <BonRichText text={message.text} />
                </div>
                {message.recommendations?.length ? <div className="grid w-full gap-2" aria-label="BON book recommendations">
                  {message.recommendations.map((recommendation) => {
                    const volume = volumes.find((item) => item.id === recommendation.volumeId);
                    if (!volume) return null;
                    return <button key={volume.id} type="button" onClick={() => {
                      setSection('catalog');
                      setOpen(false);
                      window.setTimeout(() => window.dispatchEvent(new CustomEvent('tankobonbon:open-volume', { detail: { volumeId: volume.id } })), 350);
                    }} className="group grid w-full grid-cols-[52px_minmax(0,1fr)] gap-3 rounded-xl border border-gold/40 bg-cream/90 p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-rust">
                      <span className="h-[70px] overflow-hidden rounded-md border border-gold/25 bg-parch/40">
                        <img src={volume.coverImage || '/book-placeholder.svg'} alt="" loading="lazy" className="h-full w-full object-contain" onError={(event) => { event.currentTarget.src = '/book-placeholder.svg'; }} />
                      </span>
                      <span className="min-w-0 py-0.5">
                        <strong className="line-clamp-2 block font-display text-[13px] text-umber">{volume.seriesName || volume.title}</strong>
                        <span className="mt-0.5 block font-body text-[11px] text-umber/70">{volume.bookType || 'Format unrecorded'}{volume.volume === 1 ? ' · Start with volume 1' : volume.volume > 1 ? ` · Volume ${volume.volume}` : ''}</span>
                        <span className="mt-1 block font-body text-[11px] leading-4 text-umber/80">{recommendation.reason}</span>
                        <span className={`mt-1.5 block font-body text-[10px] font-800 uppercase tracking-[0.08em] ${recommendation.availableCopies && recommendation.availableCopies > 0 ? 'text-emerald-700' : 'text-rust'}`}>{recommendation.availableCopies == null ? 'Check shelf availability' : recommendation.availableCopies > 0 ? `${recommendation.availableCopies} ${recommendation.availableCopies === 1 ? 'copy' : 'copies'} of this ${volume.volume > 0 ? 'volume' : 'edition'} on shelf` : 'No shelf copy available'}</span>
                      </span>
                    </button>;
                  })}
                </div> : null}
                {message.widgets?.length ? <BonWidgets widgets={message.widgets} volumes={volumes} onOpenVolume={(volumeId) => {
                  setSection('catalog');
                  setOpen(false);
                  window.setTimeout(() => window.dispatchEvent(new CustomEvent('tankobonbon:open-volume', { detail: { volumeId } })), 350);
                }} /> : null}
            </div>
            )}

              {thinking || catalogRefreshing ?
              <p role="status" aria-live="polite" className="tb-cut-sm w-fit rounded-2xl rounded-tl-sm border border-gold/45 bg-parch/40 px-3.5 py-2.5 font-body text-[13px] font-600 text-umber/65 shadow-sm sm:text-sm">
                {catalogRefreshing ? 'Updating the catalog...' : 'BON is searching the stacks...'}
              </p> : null}

              {/* Empty-state hint lives inside the scrollable log so it can
                  never push the composer out of the panel. */}
              {messages.length <= 1 ?
              <div className="bon-chat-empty mt-auto flex flex-col items-center gap-2 pt-4 text-center" aria-hidden="true">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-gold/35 bg-parch/25 text-rust/65">
                  <MessageCircleIcon className="h-[18px] w-[18px]" />
                </span>
                <span className="font-display text-[10px] font-700 uppercase tracking-[0.16em] text-umber/45">
                  Ask about books, quests, or your shelf
                </span>
              </div> : null}
            </div>

            <div className="bon-chat-footer shrink-0 border-t border-gold/25 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-3">
              <div className="bon-chat-suggestions flex gap-2 overflow-x-auto px-4 pb-1 pt-3">
                {suggestions.map((suggestion) =>
              <button
                key={suggestion.label}
                type="button"
                disabled={thinking || catalogRefreshing}
                onClick={() => void askBon(suggestion.label)}
                className="min-h-10 shrink-0 whitespace-nowrap rounded-full border border-gold/50 bg-parch/20 px-3.5 py-2 font-body text-[12px] font-700 leading-tight text-umber/80 transition-all duration-150 ease-out hover:-translate-y-px hover:border-gold hover:bg-parch/60 hover:text-umber disabled:cursor-wait disabled:opacity-50 lg:min-h-9 lg:py-1.5">

                    {suggestion.label}
                  </button>
              )}
              </div>

              <form
              className="bon-chat-composer flex items-center gap-2 px-4 pb-0 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                void askBon(draft);
              }}>
            
              <label className="sr-only" htmlFor="bon-input">
                Message BON
              </label>
              <textarea
              id="bon-input"
              ref={inputRef}
              value={draft}
              disabled={thinking || catalogRefreshing}
              maxLength={500}
              rows={1}
              onChange={(event) => { setDraft(event.target.value); event.target.style.height = 'auto'; event.target.style.height = `${Math.min(event.target.scrollHeight, 144)}px`; }}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void askBon(draft); } }}
              placeholder="Ask Bon anything..."
              className="tb-cut-sm bon-chat-input min-h-11 min-w-0 flex-1 resize-none border border-gold/50 bg-parch/20 px-4 py-2.5 font-body text-[16px] font-600 text-umber outline-none transition-colors duration-150 placeholder:text-umber/45 focus:border-gold focus:bg-parch/40" />
            
              <button
              type="submit"
              disabled={thinking || catalogRefreshing || !draft.trim()}
              className="group flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold bg-rust text-sand shadow-[0_3px_0_rgba(84,56,34,0.2)] transition-all duration-150 ease-out hover:-translate-y-0.5 hover:bg-umber active:translate-y-0 active:scale-95 disabled:cursor-wait disabled:opacity-50"
              aria-label="Send message">
              
                <SendIcon aria-hidden="true" className="h-4 w-4 transition-transform duration-150 ease-out group-hover:-rotate-12" />
              </button>
              </form>
            </div>
          </motion.div> :
        null}
        </AnimatePresence>

        <div className="bon-launcher-group pointer-events-none relative mr-3 flex items-end lg:mr-4">
          <AnimatePresence>
            {showBonSparkles && hovered && peeking && !open ?
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.22, ease: EASE }}
              className="absolute bottom-[129px] right-[75px] h-[138px] w-[138px]">
              <motion.span
                animate={{ y: [4, -6, 4], rotate: [0, 12, 0], opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute left-1 top-3 text-[18px] text-rust">
                ✦
              </motion.span>
              <motion.span
                animate={{ y: [-3, 5, -3], rotate: [0, -14, 0], opacity: [0.25, 0.85, 0.25] }}
                transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
                className="absolute right-1 top-9 text-[13px] text-gold">
                ✦
              </motion.span>
              <motion.span
                animate={{ scale: [0.75, 1.05, 0.75], opacity: [0.2, 0.8, 0.2] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: 0.45 }}
                className="absolute bottom-2 left-7 text-[11px] text-rust/80">
                ✧
              </motion.span>
            </motion.div> :
            null}
          </AnimatePresence>

          <AnimatePresence>
            {peeking && !open ?
            <motion.button
              key="bubble"
              type="button"
              onClick={() => setOpen(true)}
              initial={{ opacity: 0, y: 8, scale: 0.9 }}
            animate={hovered ?
            { opacity: 1, y: [0, -2, 0], scale: [1, 1.015, 1] } :
            { opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.9 }}
            transition={hovered ?
            { y: { duration: 1.45, repeat: Infinity, ease: 'easeInOut' }, scale: { duration: 1.45, repeat: Infinity, ease: 'easeInOut' }, opacity: { duration: 0.2, ease: EASE, delay: 0.18 } } :
            { duration: 0.2, ease: EASE, delay: 0.18 }}
            className="bon-dialogue-trigger pointer-events-auto absolute flex items-center justify-center gap-1.5 whitespace-nowrap border border-gold/90 bg-cream/95 px-3 py-2 shadow-[0_8px_18px_rgba(84,56,34,0.16)]">
            
              <MessageCircleIcon aria-hidden="true" className="h-4 w-4 text-rust" />
              <span className="font-display text-[13px] font-700 uppercase tracking-[0.11em] text-umber">Ask Bon</span>
              <span
              aria-hidden="true"
              className="absolute -bottom-[5px] left-1/2 h-[9px] w-[9px] rotate-45 border-b border-r border-gold bg-cream" />
            
            </motion.button> :
          null}
        </AnimatePresence>

        <motion.button
          ref={launcherRef}
          type="button"
          onClick={() => peeking ? setOpen((value) => !value) : setPeeking(true)}
          onHoverStart={beginHover}
          onHoverEnd={endHover}
          onFocus={beginHover}
          onBlur={endHover}
          aria-label={peeking ? 'Chat with BON' : 'Call BON out'}
          initial={{ x: 200 }}
          animate={
          peeking ?
          hovered ?
          { x: 0, y: [0, -2, -6, -2, 0], rotate: [0, -1, 1, -0.5, 0], scale: [1, 1.01, 1.02, 1.01, 1], filter: ['brightness(1)', 'brightness(1.025)', 'brightness(1)'] } :
          { x: 0, y: [0, -5, 0], rotate: [0, -1.2, 0], scale: 1 } :
          { x: 200, y: 0, rotate: 0 }
          }
          transition={{
            x: { duration: 0.3, ease: EASE },
            y: { duration: hovered ? 1.45 : 3.2, repeat: Infinity, ease: 'easeInOut' },
            rotate: { duration: hovered ? 1.45 : 3.2, repeat: Infinity, ease: 'easeInOut' },
            scale: { duration: hovered ? 1.45 : 0.3, repeat: hovered ? Infinity : 0, ease: 'easeInOut' },
            filter: { duration: hovered ? 1.45 : 0.3, repeat: hovered ? Infinity : 0, ease: 'easeInOut' }
          }}
          whileTap={{ scale: 0.96 }}
          className={`bon-launcher pointer-events-auto relative rounded-full drop-shadow-[0_3px_6px_rgba(84,56,34,0.14)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rust ${open ? 'hidden lg:block' : 'block'}`}>
          
          <img
            src={hovered ? BON_EXCITED_FRAMES[excitedFrame] : blinking ? BON_BLINK : BON_ART}
            alt="BON, the Tankobonbon archive guide, waving hello"
            draggable={false}
            className="bon-launcher-image absolute bottom-0 left-1/2 w-auto max-w-none -translate-x-1/2 select-none" />
          
        </motion.button>
      </div>
    </div>);

}

function BonWidgets({ widgets, volumes, onOpenVolume }: { widgets: BonWidget[]; volumes: ReturnType<typeof useGame>['volumes']; onOpenVolume: (volumeId: string) => void }) {
  return <div className="grid w-full gap-2" aria-label="BON library details">
    {widgets.map((widget, index) => {
      if (widget.type === 'progress') return <section key={`progress-${index}`} className="rounded-xl border border-gold/45 bg-cream/90 p-3"><h3 className="font-display text-[13px] font-800 text-umber">Your reading progress</h3><div className="mt-2 grid grid-cols-2 gap-2">{[['Books completed', widget.completed], ['Reading streak', `${widget.streak} days`], ['Currently reading', widget.reading], ['Quests in your list', widget.quests]].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-parch/45 p-2"><strong className="block font-display text-lg text-umber">{value}</strong><span className="text-[10px] font-700 text-umber/60">{label}</span></div>)}</div></section>;
      if (widget.type === 'rank') return <section key={`rank-${index}`} className="rounded-xl border border-gold/45 bg-cream/90 p-3"><div className="flex items-center justify-between"><div><span className="block text-[10px] font-700 uppercase tracking-[.12em] text-umber/55">Current rank</span><strong className="font-display text-lg text-umber">{widget.rank}</strong></div><strong className="font-display text-lg text-umber">{widget.points.toLocaleString()} pts</strong></div>{widget.nextRank ? <div className="mt-2"><div className="flex justify-between text-[10px] font-700 text-umber/60"><span>Next: {widget.nextRank}</span><span>{widget.pointsToNext?.toLocaleString() ?? 0} pts to go</span></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-parch"><span className="block h-full rounded-full bg-rust" style={{ width: `${Math.max(4, Math.min(96, 100 - ((widget.pointsToNext ?? 0) / Math.max(1, widget.points + (widget.pointsToNext ?? 0))) * 100))}%` }} /></div></div> : null}</section>;
      if (widget.type === 'reading') return <section key={`reading-${index}`} className="grid gap-2">{widget.items.map((item) => { const volume = volumes.find((book) => book.id === item.volumeId); return <button key={item.volumeId || item.title} type="button" onClick={() => item.volumeId && onOpenVolume(item.volumeId)} className="grid grid-cols-[42px_minmax(0,1fr)] gap-2 rounded-xl border border-gold/40 bg-cream/90 p-2 text-left"><img src={volume?.coverImage || '/book-placeholder.svg'} alt="" className="h-14 w-10 rounded object-contain" /><span><strong className="line-clamp-1 block text-[12px] text-umber">{item.title}</strong><span className="text-[10px] text-umber/60">{item.minutes} minutes · {item.status}</span></span></button>; })}</section>;
      if (widget.type === 'quests') return <section key={`quests-${index}`} className="grid gap-2">{widget.items.map((item) => <div key={item.id} className="rounded-xl border border-gold/40 bg-cream/90 p-3"><div className="flex justify-between gap-2"><strong className="text-[12px] text-umber">{item.name}</strong><span className="shrink-0 text-[10px] font-800 text-gold">{item.points} pts</span></div><p className="mt-1 text-[10px] leading-4 text-umber/65">{item.detail}</p>{item.progress !== undefined ? <div className="mt-2 h-2 overflow-hidden rounded-full bg-parch"><span className="block h-full rounded-full bg-rust" style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }} /></div> : null}<span className="mt-1 block text-[10px] font-800 uppercase tracking-[.08em] text-umber/55">{item.status}{item.progress !== undefined ? ` · ${item.progress}%` : ''}</span></div>)}</section>;
      if (widget.type === 'rewards') return <section key={`rewards-${index}`} className="grid gap-2">{widget.items.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-cream/90 p-3"><div><strong className="block text-[12px] text-umber">{item.name}</strong><span className="text-[10px] text-umber/60">{item.points} points required</span></div><span className={`shrink-0 text-[10px] font-800 uppercase ${item.eligible ? 'text-emerald-700' : 'text-umber/50'}`}>{item.eligible ? 'Ready' : 'Keep earning'}</span></div>)}</section>;
      return null;
    })}
  </div>;
}
