import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarcodeIcon, BookOpenIcon, ChevronDownIcon, LayoutGridIcon, ListIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { AnimatedIcon } from '../components/AnimatedIcon';
import { CatalogGrid } from '../components/CatalogGrid';
import { VolumeDrawer } from '../components/VolumeDrawer';
import { ReaderPageHeading } from '../components/ReaderPageHeading';
import { useGame } from '../contexts/GameContext';
import { catalogVolumeNumber, groupCatalog, matchesCatalogGroup } from '../lib/catalog-series';
import { usesReplacementSchema } from '../lib/replacement-library';
import { formatOf, genreMatches, genreOptions, subjectMatches, subjectOptions } from '../lib/catalog-filters';
import type { Volume } from '../types/library';
import './catalog-filters.css';

type Sort = 'relevance' | 'title' | 'title-desc' | 'volume' | 'newest' | 'oldest' | 'author' | 'availability';
function preference(key: string): string | null {
  try { return localStorage.getItem(`sora.catalog.${key}`); } catch { return null; }
}
const PAGE_SIZE = 24;
type Props = { query: string; onQueryChange: (value: string) => void; initialLayout: 'grid' | 'list' };
type SavedBrowse = { availability?: string; query?: string; format?: string; genre?: string; subject?: string; sort?: Sort; layout?: 'grid' | 'list'; page?: number; expandedId?: string | null };
function savedBrowse(): SavedBrowse {
  try {
    const value = JSON.parse(sessionStorage.getItem('sora.kiosk.browse') ?? '{}') as SavedBrowse;
    const safeText = (input: unknown) => typeof input === 'string' ? input.slice(0, 200) : 'All';
    return {
      format: safeText(value.format), genre: safeText(value.genre), subject: safeText(value.subject),
      availability: safeText(value.availability),
      sort: ['relevance', 'title', 'title-desc', 'volume', 'newest', 'oldest', 'author', 'availability'].includes(value.sort ?? '') ? value.sort : 'relevance',
      layout: value.layout === 'list' ? 'list' : 'grid',
      page: Number.isSafeInteger(value.page) && Number(value.page) > 0 ? Math.min(Number(value.page), 10000) : 1,
      expandedId: typeof value.expandedId === 'string' ? value.expandedId.slice(0, 100) : null,
    };
  } catch { return {}; }
}

export function Catalog({ query, onQueryChange, initialLayout }: Props) {
  const { volumes: catalogRecords, loading, error, refresh } = useGame();
  const volumes = useMemo(() => catalogRecords.filter(volume => !volume.archivedAt), [catalogRecords]);
  const [mode, setMode] = useState<'series' | 'books'>(() => preference('mode') === 'books' ? 'books' : 'series');
  const groups = useMemo(() => groupCatalog(volumes, mode), [volumes, mode]);
  const formats = useMemo(() => [...new Set(volumes.map(formatOf))].sort((a,b) => { const order = ['Manga','Light Novel','Adult Manga']; return (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)) || a.localeCompare(b); }), [volumes]);
  const genres = useMemo(() => genreOptions(volumes), [volumes]);
  const subjects = useMemo(() => subjectOptions(volumes), [volumes]);
  const [draft, setDraft] = useState(query);
  const [format, setFormat] = useState(() => savedBrowse().format ?? 'All');
  const [genre, setGenre] = useState(() => savedBrowse().genre ?? 'All');
  const [availability, setAvailability] = useState('All');
  const [subject, setSubject] = useState(() => savedBrowse().subject ?? 'All');
  const [sort, setSort] = useState<Sort>(() => savedBrowse().sort ?? 'relevance');
  const [layout, setLayout] = useState<'grid'|'list'>(() => preference('layout') === 'list' ? 'list' : preference('layout') === 'grid' ? 'grid' : savedBrowse().layout ?? initialLayout);
  useEffect(() => {
    try { localStorage.setItem('sora.catalog.mode', mode); localStorage.setItem('sora.catalog.layout', layout); } catch { /* Storage may be disabled. */ }
  }, [mode, layout]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [selected, setSelected] = useState<Volume|null>(null);
  const [expandedId, setExpandedId] = useState<string|null>(() => savedBrowse().expandedId ?? null);
  const [page, setPage] = useState(() => savedBrowse().page ?? 1);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (window.location.pathname.startsWith('/kiosk')) {
      sessionStorage.setItem('sora.kiosk.browse', JSON.stringify({ query, format, genre, subject, sort, layout, page, expandedId }));
    }
  }, [query, format, genre, subject, sort, layout, page, expandedId]);
  useEffect(() => setDraft(query), [query]);
  useEffect(() => { const timer = window.setTimeout(() => onQueryChange(draft), 250); return () => window.clearTimeout(timer); }, [draft, onQueryChange]);
  useEffect(() => { const open = (event: Event) => { const id = (event as CustomEvent<{volumeId?:string}>).detail?.volumeId; const found = volumes.find(volume => volume.id === id); if (found) setSelected(found); }; window.addEventListener('tankobonbon:open-volume', open); return () => window.removeEventListener('tankobonbon:open-volume', open); }, [volumes]);
  useEffect(() => {
    if (window.location.pathname.startsWith('/kiosk') || !volumes.length) return;
    const id = sessionStorage.getItem('sora.kiosk.selected-volume');
    if (!id) return;
    sessionStorage.removeItem('sora.kiosk.selected-volume');
    const found = volumes.find(volume => volume.id === id);
    if (found) setSelected(found);
  }, [volumes]);
  useEffect(() => { if (!filtersOpen) return; const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setFiltersOpen(false); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [filtersOpen]);
  useEffect(() => { if (!filtersOpen) return; const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = overflow; }; }, [filtersOpen]);
  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const score = (title: string) => !needle ? 0 : title.toLocaleLowerCase() === needle ? 3 : title.toLocaleLowerCase().startsWith(needle) ? 2 : title.toLocaleLowerCase().includes(needle) ? 1 : 0;
    return groups.filter(group => matchesCatalogGroup(group, query) && group.volumes.some(volume =>
      (format === 'All' || formatOf(volume) === format) && (genre === 'All' || genreMatches(volume, genre)) &&
      (subject === 'All' || subjectMatches(volume, subject)) && (availability === 'All' || (availability === 'Available' ? volume.copies > 0 : volume.copies === 0))))
      .sort((a,b) => {
        const title = a.title.localeCompare(b.title, undefined, { numeric: true }) || a.id.localeCompare(b.id);
        if (sort === 'title') return title;
        if (sort === 'title-desc') return -title;
        if (sort === 'author') return a.author.localeCompare(b.author) || title;
        if (sort === 'volume') return (catalogVolumeNumber(a.cover) ?? Infinity) - (catalogVolumeNumber(b.cover) ?? Infinity) || title;
        if (sort === 'availability') return Number(b.copies > 0) - Number(a.copies > 0) || b.copies - a.copies || title;
        if (sort === 'newest' || sort === 'oldest') {
          const date = (items: Volume[]) => items.map(v => Date.parse(v.addedAt ?? '')).filter(Number.isFinite);
          const left = date(a.volumes), right = date(b.volumes);
          if (!left.length || !right.length) return Number(!left.length) - Number(!right.length) || title;
          return (sort === 'newest' ? Math.max(...right) - Math.max(...left) : Math.min(...left) - Math.min(...right)) || title;
        }
        const series = (a.cover.seriesName ?? a.title).localeCompare(b.cover.seriesName ?? b.title);
        return score(b.title) - score(a.title) || series || (catalogVolumeNumber(a.cover) ?? Infinity) - (catalogVolumeNumber(b.cover) ?? Infinity) || title;
      });
  }, [groups, query, format, genre, subject, availability, sort]);
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const visible = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const initialFilters = useRef(true);
  useEffect(() => { if (initialFilters.current) { initialFilters.current = false; return; } setPage(1); setExpandedId(null); }, [query, format, genre, subject, sort]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const clear = () => { setDraft(''); onQueryChange(''); setFormat('All'); setGenre('All'); setSubject('All'); setAvailability('All'); };
  const chips = [[format,setFormat,'Format'],[genre,setGenre,'Genre'],[subject,setSubject,'Subject'],[availability,setAvailability,'Availability']] as const;
  const suggestions = draft.trim() ? groups.filter(group => matchesCatalogGroup(group,draft)).slice(0,5) : [];

  return <div className="reader-catalog space-y-5">
    <ReaderPageHeading kind="catalog" title="Browse books" detail={`${groups.length.toLocaleString()} titles and series · ${volumes.filter(volume => !volume.archivedAt).length.toLocaleString()} editions in the library`}>{usesReplacementSchema && <div className="catalog-borrow-action"><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('tankobonbon:borrow-book'))} className="tb-button-primary tb-cut-sm"><BarcodeIcon aria-hidden="true" /> Borrow Book</button><span>Scan your physical book to begin.</span></div>}</ReaderPageHeading>
    <section className="catalog-discovery tb-surface rounded-2xl border border-gold/30" aria-label="Find books">
      <div className="catalog-discovery-top">
        <div className="catalog-discovery-intro"><p className="catalog-discovery-eyebrow">Find your next read</p><label htmlFor="catalog-search" className="catalog-discovery-title">What would you like to read?</label><p>Search the shelves or follow an interest.</p></div>
        <div className="catalog-discovery-search-wrap"><div className="catalog-discovery-search tb-input"><AnimatedIcon name="search" size={20} fallback={SearchIcon}/><input id="catalog-search" autoComplete="off" value={draft} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 150)} onChange={event => setDraft(event.target.value)} placeholder="Search books, authors, or series" className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-umber/45"/>{draft && <button type="button" onClick={() => { setDraft(''); onQueryChange(''); }} aria-label="Clear search"><XIcon className="h-4 w-4"/></button>}</div>
          {suggestions.length > 0 && searchFocused && <div className="catalog-discovery-suggestions rounded-xl border border-gold/25 bg-cream p-2" role="listbox" aria-label="Search suggestions">{suggestions.map(group => <button key={group.id} type="button" role="option" aria-selected={false} onClick={() => { setDraft(group.title); onQueryChange(group.title); setSearchFocused(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-parch/40"><strong>{group.title}</strong><span className="ml-2 text-xs text-umber/55">{group.author}</span></button>)}</div>}
        </div>
      </div>
      <div className="catalog-discovery-options"><div className="catalog-discovery-option"><p>Format</p><div>{['All',...formats].map(item => <button key={item} type="button" aria-pressed={format === item} onClick={() => setFormat(item)} className={format === item ? 'is-active' : ''}>{item === 'All' ? 'All formats' : item === 'Light Novel' ? 'Light Novels' : item}</button>)}</div></div>
        {subjects.length > 0 && <div className="catalog-discovery-option"><p>Browse by interest</p><div>{subjects.map(item => <button key={item} type="button" aria-pressed={subject === item} onClick={() => setSubject(subject === item ? 'All' : item)} className={subject === item ? 'is-active' : ''}>{item}</button>)}</div></div>}
      </div>
    </section>
    <div role="group" aria-label="Catalog browsing mode" className="flex flex-wrap gap-2">{([['series', 'By Series'], ['books', 'All Books']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`min-h-11 rounded-full border px-4 text-sm font-800 ${mode === value ? 'border-umber bg-umber text-cream' : 'border-gold/40 bg-cream text-umber'}`}>{label}</button>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" onClick={() => setFiltersOpen(true)} aria-expanded={filtersOpen} className="tb-button-secondary tb-cut-sm min-h-11 px-4"><AnimatedIcon name="filter" size={16} fallback={SlidersHorizontalIcon}/> Filters</button><div className="flex min-w-0 flex-wrap items-center gap-2"><label htmlFor="catalog-sort" className="text-xs font-800">Sort</label><select id="catalog-sort" value={sort} onChange={event => setSort(event.target.value as Sort)} className="tb-input min-h-11 rounded-lg px-3 text-xs"><option value="relevance">Relevance</option><option value="title">Title A–Z</option><option value="title-desc">Title Z–A</option><option value="volume">Volume number</option><option value="author">Author name</option><option value="newest">Recently added</option><option value="oldest">Oldest added</option><option value="availability">Available first</option></select><button type="button" aria-label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')} className="tb-input grid h-11 w-11 place-items-center rounded-lg"><LayoutGridIcon className="h-4 w-4"/></button><button type="button" aria-label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')} className="tb-input grid h-11 w-11 place-items-center rounded-lg"><ListIcon className="h-4 w-4"/></button></div></div>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <strong aria-live="polite" className="mr-2 text-umber">{results.length.toLocaleString()} {results.length === 1 ? 'result' : 'results'}</strong>
      {query && <Chip text={`Search: ${query}`} remove={() => { setDraft(''); onQueryChange(''); }} />}
      {chips.map(([value,setValue,label]) => value !== 'All' && <Chip key={label} text={`${label}: ${value}`} remove={() => setValue('All')} />)}
      {(query || chips.some(([value]) => value !== 'All')) && <button type="button" onClick={clear} className="min-h-10 px-2 text-xs font-800 text-rust underline">Clear all</button>}
    </div>
    {filtersOpen && createPortal(
      <div className="catalog-filter-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setFiltersOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="catalog-filter-title" aria-describedby="catalog-filter-description" className="catalog-filter-dialog">
          <header className="catalog-filter-header">
            <div className="catalog-filter-header-copy">
              <span className="catalog-filter-mark" aria-hidden="true"><SlidersHorizontalIcon /></span>
              <div>
                <p className="catalog-filter-eyebrow">Explore the collection</p>
                <h2 id="catalog-filter-title">Find your next read</h2>
                <p id="catalog-filter-description">Choose what matters to you. Your results update as you go.</p>
              </div>
            </div>
            <button type="button" onClick={() => setFiltersOpen(false)} aria-label="Close filters" className="catalog-filter-close" autoFocus><XIcon aria-hidden="true" /></button>
          </header>
          <div className="catalog-filter-body">
            <div className="catalog-filter-summary"><BookOpenIcon aria-hidden="true" /><span><strong>{results.length.toLocaleString()}</strong> {results.length === 1 ? 'title matches' : 'titles match'} your choices</span></div>
            <div className="catalog-filter-grid">
              <Filter number="01" label="Format" hint="Choose the kind of book" value={format} options={formats} onChange={setFormat}/>
              <Filter number="02" label="Genre" hint="Find the mood you want" value={genre} options={genres} onChange={setGenre}/>
              <Filter number="04" label="Availability" hint="Filter shelf availability" value={availability} options={["Available","Unavailable"]} onChange={setAvailability}/>
              <Filter number="03" label="Subject" hint="Follow your interests" value={subject} options={subjects} onChange={setSubject}/>
            </div>
          </div>
          <footer className="catalog-filter-footer">
            <button type="button" onClick={clear} className="catalog-filter-reset">Clear all</button>
            <button type="button" onClick={() => setFiltersOpen(false)} className="catalog-filter-apply">Show {results.length.toLocaleString()} {results.length === 1 ? 'book' : 'books'} <span aria-hidden="true">→</span></button>
          </footer>
        </section>
      </div>, document.body)}
    {visible.length ? <CatalogGrid items={visible} layout={layout} expandedId={expandedId} onToggle={id => setExpandedId(current => current === id ? null : id)} onSelect={setSelected}/> : <div className="tb-state tb-cut-sm text-center" role="status">
      <BookOpenIcon className="mx-auto h-9 w-9 text-gold"/>
      <h2 className="mt-3 font-display text-xl font-900">{loading ? 'Loading the collection' : error && !volumes.length ? 'The collection could not load' : volumes.length ? 'No books match these choices' : 'No books in the collection yet'}</h2>
      <p className="mt-2 text-sm text-umber/60">{loading ? 'Your books will appear here shortly.' : error && !volumes.length ? error : volumes.length ? 'Try removing a format, genre, subject, or search term.' : 'Please check back after the library adds its first books.'}</p>
      {!loading && (error && !volumes.length ? <button type="button" onClick={() => void refresh()} className="tb-button-primary tb-cut-sm mt-4 min-h-11 px-5">Try again</button> : volumes.length > 0 ? <button type="button" onClick={clear} className="tb-button-primary tb-cut-sm mt-4 min-h-11 px-5">Show all books</button> : null)}
    </div>}
    {pages > 1 && <nav aria-label="Collection pages" className="flex items-center justify-center gap-3 pb-5 text-sm font-700"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="tb-button-secondary tb-cut-sm min-h-11 px-4 disabled:opacity-40">Previous</button><span>Page {page} of {pages}</span><button type="button" disabled={page === pages} onClick={() => setPage(page + 1)} className="tb-button-secondary tb-cut-sm min-h-11 px-4 disabled:opacity-40">Next</button></nav>}
    <VolumeDrawer volume={selected ? volumes.find(v => v.id === selected.id) ?? null : null} onClose={() => setSelected(null)}/>
  </div>;
}

function Chip({text,remove}:{text:string;remove:()=>void}) { return <button type="button" onClick={remove} aria-label={`Remove ${text}`} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-gold/40 bg-parch/30 px-3 text-xs font-800 text-umber">{text}<XIcon className="h-3 w-3"/></button>; }
function Filter({number,label,hint,value,options,onChange}:{number:string;label:string;hint:string;value:string;options:string[];onChange:(value:string)=>void}) { return <label className={`catalog-filter-field ${value !== 'All' ? 'is-active' : ''}`}><span className="catalog-filter-field-top"><span className="catalog-filter-number">{number}</span><span><strong>{label}</strong><small>{hint}</small></span></span><span className="catalog-filter-select-wrap"><select value={value} onChange={event => onChange(event.target.value)}><option value="All">All {label.toLowerCase()}s</option>{options.map(option => <option key={option} value={option}>{option}</option>)}</select><ChevronDownIcon aria-hidden="true" /></span></label>; }
