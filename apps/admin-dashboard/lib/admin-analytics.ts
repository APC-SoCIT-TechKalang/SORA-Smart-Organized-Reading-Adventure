import { normalizeGenreLabels } from "../../../shared/catalog-genres.ts";
import { standardCatalogTitle } from "./catalog-title.ts";
import type { ConversationPlan } from "./analytics-conversation.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

const ZONE = "Asia/Manila";
const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFormatter = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" });
const dayKey = (date: Date) => dayFormatter.format(date);
const dayStart = (day: string) => new Date(`${day}T00:00:00+08:00`);
const addDays = (day: string, count: number) => { const date = dayStart(day); date.setUTCDate(date.getUTCDate() + count); return dayKey(date); };
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const addMonths = (day: string, count: number) => { const [year, month] = day.split("-").map(Number); return `${new Date(Date.UTC(year, month - 1 + count, 1)).toISOString().slice(0, 7)}-01`; };

export type Period = { start: string; end: string; label: string };
export function resolvePeriod(question: string, history: { role: string; content: string }[], supplied?: { from?: string; to?: string }): Period {
  const today = dayKey(new Date());
  const q = question.toLowerCase();
  let start = addDays(today, -29), end = addDays(today, 1), label = "Last 30 days";
  if (/\b(today|ngayong araw)\b/.test(q)) { start = today; label = "Today"; }
  else if (/\b(yesterday|kahapon)\b/.test(q)) { start = addDays(today, -1); end = today; label = "Yesterday"; }
  else if (/\b(last|previous|nakaraang) month\b|\blast month\b/.test(q)) { end = monthStart(today); start = addMonths(end, -1); label = "Previous month"; }
  else if (/\b(this month|ngayong buwan)\b/.test(q)) { start = monthStart(today); label = "This month"; }
  else if (/\b(last|previous|nakaraang) week\b/.test(q)) { end = addDays(today, -(new Date(`${today}T12:00:00+08:00`).getUTCDay() + 6) % 7); start = addDays(end, -7); label = "Previous week"; }
  else if (/\b(this week|ngayong linggo)\b/.test(q)) { start = addDays(today, -((new Date(`${today}T12:00:00+08:00`).getUTCDay() + 6) % 7)); label = "This week"; }
  else if (/\b(last|past|previous) 7 days\b/.test(q)) { start = addDays(today, -6); label = "Last 7 days"; }
  else if (/\b(last|past|previous) 30 days\b/.test(q)) { label = "Last 30 days"; }
  else if (/\b\d{4}-\d{2}-\d{2}\s+(?:to|through|until)\s+\d{4}-\d{2}-\d{2}\b/.test(q)) {
    const dates = q.match(/(\d{4}-\d{2}-\d{2})\s+(?:to|through|until)\s+(\d{4}-\d{2}-\d{2})/);
    if (dates && dates[1] <= dates[2] && dates[2] <= today && dayStart(dates[2]).getTime() - dayStart(dates[1]).getTime() <= 366 * 86400000) { start = dates[1]; end = addDays(dates[2], 1); label = `${dates[1]} to ${dates[2]}`; }
  }
  else if (supplied?.from && supplied?.to && /^\d{4}-\d{2}-\d{2}$/.test(supplied.from) && /^\d{4}-\d{2}-\d{2}$/.test(supplied.to) && supplied.from <= supplied.to && supplied.to <= today && dayStart(supplied.to).getTime() - dayStart(supplied.from).getTime() <= 366 * 86400000) { start = supplied.from; end = addDays(supplied.to, 1); label = `${start} to ${supplied.to}`; }
  else if (/\b(compare|those two periods|that period|what about|how about)\b/.test(q)) {
    const previous = [...history].reverse().find(item => item.role === "user" && /\b(today|yesterday|this month|last month|this week|last week|7 days|30 days)\b/i.test(item.content));
    if (previous) return resolvePeriod(previous.content, [], supplied);
  }
  return { start, end, label };
}

type Session = { session_id: number; user_id: string | null; copy_id: number | null; borrow_date: string; return_date: string | null; session_status: string };
type Book = { book_id: number; title: string; series_name: string | null; book_type: string | null; book_genre: string | null; volume_number: number | null; archived_at: string | null; coverimage_url: string | null; authors: { author_firstname: string; author_lastname: string } | null };
type Copy = { copy_id: number; book_id: number; copy_status: string };
type Enrollment = { user_id?: string; quest_status: string; quests?: { quest_name: string } | null };
type Redemption = { redemption_status: string; reward_id: number; rewards: { reward_name: string } | null };

async function allRows<T>(client: SupabaseClient, table: string, select: string, key: string, filters: (query: any) => any = query => query, max = 10000): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; offset <= max; offset += 1000) {
    const page = await filters(client.schema("sora_v2").from(table).select(select)).order(key).range(offset, offset + 999);
    if (page.error) throw new Error(`${table}: ${page.error.message}`);
    const rows = (page.data ?? []) as T[];
    if (offset === max && rows.length) throw new Error(`${table} exceeds the verified analytics limit; narrow the period.`);
    result.push(...rows);
    if (rows.length < 1000) break;
  }
  return result;
}

export async function loadAnalytics(client: SupabaseClient, period: Period, plan?: ConversationPlan) {
  const start = dayStart(period.start).toISOString(), end = dayStart(period.end).toISOString();
  const scoped = Boolean(plan?.formats.length || plan?.excludeFormats.length || plan?.genres.length || plan?.excludeGenres.length);
  const needsCatalog = !plan || scoped || ["overview", "most", "least", "unread", "genres", "inventory", "acquisition"].includes(plan.metric);
  const needsSessions = !plan || !["inventory", "quests", "quest_completions", "rewards", "reward_pickups"].includes(plan.metric);
  const needsQuests = !plan || ["overview", "quests", "quest_completions"].includes(plan.metric);
  const needsRewards = !plan || ["overview", "rewards", "reward_pickups"].includes(plan.metric);
  const results = await Promise.allSettled([
    !needsSessions ? Promise.resolve([] as Session[]) : allRows<Session>(client, "sessions", "session_id,user_id,copy_id,borrow_date,return_date,session_status", "session_id", query => query.gte("borrow_date", start).lt("borrow_date", end), 20000),
    !needsCatalog ? Promise.resolve([] as Book[]) : allRows<Book>(client, "books", "book_id,title,series_name,book_type,book_genre,volume_number,archived_at,coverimage_url,authors(author_firstname,author_lastname)", "book_id", undefined, 10000),
    !needsCatalog ? Promise.resolve([] as Copy[]) : allRows<Copy>(client, "book_copies", "copy_id,book_id,copy_status", "copy_id", undefined, 50000),
    !needsQuests ? Promise.resolve([] as Enrollment[]) : allRows<Enrollment>(client, "user_quests", "user_id,quest_status,quests(quest_name)", "user_quest_id", query => query.gte(plan?.metric === "quest_completions" ? "completed_at" : "assigned_at", start).lt(plan?.metric === "quest_completions" ? "completed_at" : "assigned_at", end), 20000),
    !needsRewards ? Promise.resolve([] as Redemption[]) : allRows<Redemption>(client, "redemptions", "redemption_status,reward_id,rewards(reward_name)", "redemption_id", query => query.gte(plan?.metric === "reward_pickups" ? "fulfilled_at" : "redeemed_at", start).lt(plan?.metric === "reward_pickups" ? "fulfilled_at" : "redeemed_at", end), 20000),
    plan && plan.metric !== "overview" ? Promise.resolve({ count: null, error: null }) : client.schema("sora_v2").from("sessions").select("session_id", { count: "exact", head: true }).neq("session_status", "CLOSED"),
  ]);
  const labels = ["sessions", "books", "copies", "quests", "rewards", "active sessions"];
  const unavailable = results.flatMap((result, index) => result.status === "rejected" ? [labels[index]] : []);
  if ((!plan || plan.metric === "overview") && results[5].status === "fulfilled" && (results[5].value.error || results[5].value.count === null)) unavailable.push("active sessions");
  if (unavailable.length === results.length) throw new Error("All analytics sources are unavailable");
  let sessions = results[0].status === "fulfilled" ? results[0].value as Session[] : [];
  const books = results[1].status === "fulfilled" ? results[1].value as Book[] : [];
  const copies = results[2].status === "fulfilled" ? results[2].value as Copy[] : [];
  const enrollments = results[3].status === "fulfilled" ? results[3].value as Enrollment[] : [];
  const redemptions = results[4].status === "fulfilled" ? results[4].value as Redemption[] : [];
  const activeCount = results[5].status === "fulfilled" && !results[5].value.error ? results[5].value.count : null;
  const bookById = new Map(books.map(book => [book.book_id, book]));
  const copyById = new Map(copies.map(copy => [copy.copy_id, copy]));
  const eligible = (book: Book) => {
    if (book.archived_at) return false;
    const format = book.book_type === "Adult Manga" ? "Manga" : book.book_type;
    const genres = normalizeGenreLabels(book.book_genre ?? "").map(v => v.toLowerCase());
    return (!plan?.formats.length || plan.formats.includes(format ?? "")) && !plan?.excludeFormats.includes(format ?? "")
      && (!plan?.genres.length || (plan.metric === "genres" ? plan.genres.some(v => genres.includes(v.toLowerCase())) : plan.genres.every(v => genres.includes(v.toLowerCase())))) && !plan?.excludeGenres.some(v => genres.includes(v.toLowerCase()));
  };
  const filtered = Boolean(plan && (plan.formats.length || plan.excludeFormats.length || plan.genres.length || plan.excludeGenres.length));
  if (filtered) sessions = sessions.filter(session => { const book = bookById.get(copyById.get(session.copy_id ?? -1)?.book_id ?? -1); return book && eligible(book); });
  if (filtered && (unavailable.includes("books") || unavailable.includes("copies"))) unavailable.push("sessions");
  const copiesPerBook = new Map<number, number>();
  for (const copy of copies) if (copy.copy_status !== "Withdrawn") copiesPerBook.set(copy.book_id, (copiesPerBook.get(copy.book_id) ?? 0) + 1);
  const counts = new Map<number, number>(), genres = new Map<string, number>(), days = new Map<string, number>(), hours = new Map<number, number>();
  let completed = 0, minutes = 0;
  const unique = new Set<string>();
  for (const session of sessions) {
    if (session.user_id) unique.add(session.user_id);
    const book = bookById.get(copyById.get(session.copy_id ?? -1)?.book_id ?? -1);
    if (book && eligible(book)) {
      counts.set(book.book_id, (counts.get(book.book_id) ?? 0) + 1);
      for (const genre of normalizeGenreLabels(book.book_genre ?? "")) genres.set(genre, (genres.get(genre) ?? 0) + 1);
    }
    const day = dayKey(new Date(session.borrow_date)); days.set(day, (days.get(day) ?? 0) + 1);
    const hour = Number(hourFormatter.format(new Date(session.borrow_date)));
    hours.set(hour, (hours.get(hour) ?? 0) + 1);
    if (session.return_date) { completed++; minutes += Math.max(0, Math.floor((new Date(session.return_date).getTime() - new Date(session.borrow_date).getTime()) / 60000)); }
  }
  const ranked = books.filter(eligible).map(book => ({ id: book.book_id, author: book.authors ? `${book.authors.author_firstname} ${book.authors.author_lastname}`.trim() : "Unknown creator", volume: book.volume_number, cover: book.coverimage_url, title: standardCatalogTitle(book.title, book.series_name ?? "", String(book.volume_number ?? ""), book.book_type ?? ""), series: book.series_name, format: book.book_type, sessions: counts.get(book.book_id) ?? 0, copies: copiesPerBook.get(book.book_id) ?? 0 })).sort((a, b) => b.sessions - a.sessions || a.title.localeCompare(b.title) || a.id - b.id);
  const questCounts = new Map<string, number>();
  for (const enrollment of enrollments) { const name = enrollment.quests?.quest_name; if (name) questCounts.set(name, (questCounts.get(name) ?? 0) + 1); }
  const rewardCounts = new Map<string, number>();
  for (const redemption of redemptions) if (redemption.redemption_status !== "CANCELLED" && (plan?.metric !== "reward_pickups" || redemption.redemption_status === "FULFILLED")) { const name = redemption.rewards?.reward_name ?? `Reward ${redemption.reward_id}`; rewardCounts.set(name, (rewardCounts.get(name) ?? 0) + 1); }
  return {
    period: { ...period, timezone: ZONE }, refreshedAt: new Date().toISOString(), unavailable,
    definitions: `Inventory titles means registered volume/edition records, not unique series. Copies exclude withdrawn stock. Inventory is a current snapshot, not historical stock. Active title rankings and genre activity include eligible active catalog books within the selected reporting period. Historical totals remain scoped to the selected period. A reading session is a session started in this period. Minutes use completed sessions' borrow/return timestamps. Genre counts may include a session in multiple genres. ${plan?.metric === "quest_completions" ? "Quest completion mode uses completed_at and unique completing readers." : "Quest cohort mode uses assigned_at."} Quests normally count enrollments assigned in the period and their current completion status, not completions occurring in the period. ${plan?.metric === "reward_pickups" ? "Reward pickup mode uses fulfilled_at and FULFILLED status." : "Reward request mode uses redeemed_at."} Rewards normally count non-cancelled redemption requests placed in the period, not pickup dates. Format and genre filters apply to catalog and reading activity, not quests or rewards. Popularity means recorded sessions, not reader preference or circulation demand.`,
    sessions: unavailable.includes("sessions") ? null : sessions.length, completedSessions: unavailable.includes("sessions") ? null : completed, readingMinutes: unavailable.includes("sessions") ? null : minutes, averageReadingMinutes: unavailable.includes("sessions") || !completed ? null : Math.round(minutes / completed),
    uniqueReaders: unavailable.includes("sessions") ? null : unique.size, activeSessionsNow: activeCount,
    mostUsed: ranked.filter(item => item.sessions > 0), leastUsed: [...ranked].sort((a, b) => a.sessions - b.sessions || a.title.localeCompare(b.title) || a.id - b.id),
    genres: [...genres].filter(([genre]) => !plan?.genres.length || plan.genres.some(value => value.toLowerCase() === genre.toLowerCase())).sort((a, b) => b[1] - a[1]).slice(0, plan?.limit ?? 12).map(([genre, sessions]) => ({ genre, sessions })),
    dailySessions: unavailable.includes("sessions") ? [] : Array.from({ length: Math.min(366, Math.max(0, Math.round((dayStart(period.end).getTime() - dayStart(period.start).getTime()) / 86400000))) }, (_, index) => { const day = addDays(period.start, index); return { day, sessions: days.get(day) ?? 0 }; }),
    busiestHours: [...hours].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, plan?.limit ?? 5).map(([hour, sessions]) => ({ hourPHT: hour, sessions })),
    inventory: { titles: unavailable.includes("books") ? null : books.filter(eligible).length, copies: unavailable.includes("copies") || unavailable.includes("books") ? null : copies.filter(copy => copy.copy_status !== "Withdrawn" && bookById.has(copy.book_id) && eligible(bookById.get(copy.book_id)!)).length, onShelf: unavailable.includes("copies") || unavailable.includes("books") ? null : copies.filter(copy => copy.copy_status === "In-Shelf" && bookById.has(copy.book_id) && eligible(bookById.get(copy.book_id)!)).length },
    quests: { ranking: unavailable.includes("quests") ? null : [...questCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, plan?.limit ?? 5).map(([name, enrollments]) => ({ name, enrollments })), uniqueCompleters: unavailable.includes("quests") ? null : new Set(enrollments.filter(item => item.quest_status === "COMPLETED" && item.user_id).map(item => item.user_id)).size, enrollments: unavailable.includes("quests") ? null : enrollments.length, completed: unavailable.includes("quests") ? null : enrollments.filter(item => item.quest_status === "COMPLETED").length },
    rewards: [...rewardCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, plan?.limit ?? 8).map(([name, redemptions]) => ({ name, redemptions })),
  };
}
