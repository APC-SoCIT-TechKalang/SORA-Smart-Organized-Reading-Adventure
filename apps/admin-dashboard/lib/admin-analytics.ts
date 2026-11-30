import { afterReportingBaseline } from "../../../shared/reporting-baseline.ts";
import { normalizeGenreLabels } from "../../../shared/catalog-genres.ts";
import { standardCatalogTitle } from "./catalog-title.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

const ZONE = "Asia/Manila";
const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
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
type Enrollment = { quest_status: string };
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

export async function loadAnalytics(client: SupabaseClient, period: Period) {
  const start = dayStart(period.start).toISOString(), end = dayStart(period.end).toISOString();
  const results = await Promise.allSettled([
    allRows<Session>(client, "sessions", "session_id,user_id,copy_id,borrow_date,return_date,session_status", "session_id", query => query.gte("borrow_date", start).lt("borrow_date", end), 20000),
    allRows<Book>(client, "books", "book_id,title,series_name,book_type,book_genre,volume_number,archived_at,coverimage_url,authors(author_firstname,author_lastname)", "book_id", undefined, 10000),
    allRows<Copy>(client, "book_copies", "copy_id,book_id,copy_status", "copy_id", undefined, 50000),
    allRows<Enrollment>(client, "user_quests", "quest_status", "user_quest_id", undefined, 20000),
    allRows<Redemption>(client, "redemptions", "redemption_status,reward_id,rewards(reward_name)", "redemption_id", undefined, 20000),
    client.schema("sora_v2").from("sessions").select("session_id", { count: "exact", head: true }).neq("session_status", "CLOSED"),
  ]);
  const labels = ["sessions", "books", "copies", "quests", "rewards", "active sessions"];
  const unavailable = results.flatMap((result, index) => result.status === "rejected" ? [labels[index]] : []);
  if (results[5].status === "fulfilled" && (results[5].value.error || results[5].value.count === null)) unavailable.push("active sessions");
  if (unavailable.length === results.length) throw new Error("All analytics sources are unavailable");
  const sessions = results[0].status === "fulfilled" ? results[0].value as Session[] : [];
  const books = results[1].status === "fulfilled" ? results[1].value as Book[] : [];
  const copies = results[2].status === "fulfilled" ? results[2].value as Copy[] : [];
  const enrollments = results[3].status === "fulfilled" ? results[3].value as Enrollment[] : [];
  const redemptions = results[4].status === "fulfilled" ? results[4].value as Redemption[] : [];
  const activeCount = results[5].status === "fulfilled" && !results[5].value.error ? results[5].value.count : null;
  const bookById = new Map(books.map(book => [book.book_id, book]));
  const copyById = new Map(copies.map(copy => [copy.copy_id, copy]));
  const copiesPerBook = new Map<number, number>();
  for (const copy of copies) copiesPerBook.set(copy.book_id, (copiesPerBook.get(copy.book_id) ?? 0) + 1);
  const counts = new Map<number, number>(), genres = new Map<string, number>(), days = new Map<string, number>(), hours = new Map<number, number>();
  let completed = 0, minutes = 0;
  const unique = new Set<string>();
  for (const session of sessions) {
    if (session.user_id) unique.add(session.user_id);
    const book = bookById.get(copyById.get(session.copy_id ?? -1)?.book_id ?? -1);
    if (book && !book.archived_at && afterReportingBaseline(session.borrow_date, process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT)) {
      counts.set(book.book_id, (counts.get(book.book_id) ?? 0) + 1);
      for (const genre of normalizeGenreLabels(book.book_genre ?? "")) genres.set(genre, (genres.get(genre) ?? 0) + 1);
    }
    const day = dayKey(new Date(session.borrow_date)); days.set(day, (days.get(day) ?? 0) + 1);
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date(session.borrow_date)));
    hours.set(hour, (hours.get(hour) ?? 0) + 1);
    if (session.return_date) { completed++; minutes += Math.max(0, Math.floor((new Date(session.return_date).getTime() - new Date(session.borrow_date).getTime()) / 60000)); }
  }
  const ranked = books.filter(book => !book.archived_at).map(book => ({ id: book.book_id, author: book.authors ? `${book.authors.author_firstname} ${book.authors.author_lastname}`.trim() : "Unknown creator", volume: book.volume_number, cover: book.coverimage_url, title: standardCatalogTitle(book.title, book.series_name ?? "", String(book.volume_number ?? ""), book.book_type ?? ""), series: book.series_name, format: book.book_type, sessions: counts.get(book.book_id) ?? 0, copies: copiesPerBook.get(book.book_id) ?? 0 })).sort((a, b) => b.sessions - a.sessions || a.title.localeCompare(b.title));
  const rewardCounts = new Map<string, number>();
  for (const redemption of redemptions) if (redemption.redemption_status !== "CANCELLED") { const name = redemption.rewards?.reward_name ?? `Reward ${redemption.reward_id}`; rewardCounts.set(name, (rewardCounts.get(name) ?? 0) + 1); }
  return {
    period: { ...period, timezone: ZONE }, refreshedAt: new Date().toISOString(), unavailable,
    definitions: `Active title rankings and genre activity use reporting baseline ${process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT || "not configured"}. Historical totals remain scoped to the selected period. A reading session is a session started in this period. Minutes use completed sessions' borrow/return timestamps. Genre counts may include a session in multiple genres. Quest and reward counts are all-time because dated completion data is unavailable in this snapshot. Popularity means recorded sessions, not reader preference or circulation demand.`,
    sessions: unavailable.includes("sessions") ? null : sessions.length, completedSessions: unavailable.includes("sessions") ? null : completed, readingMinutes: unavailable.includes("sessions") ? null : minutes, averageReadingMinutes: unavailable.includes("sessions") || !completed ? null : Math.round(minutes / completed),
    uniqueReaders: unavailable.includes("sessions") ? null : unique.size, activeSessionsNow: activeCount,
    mostUsed: ranked.filter(item => item.sessions > 0), leastUsed: [...ranked].sort((a, b) => a.sessions - b.sessions || a.title.localeCompare(b.title)),
    genres: [...genres].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([genre, sessions]) => ({ genre, sessions })),
    dailySessions: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([day, sessions]) => ({ day, sessions })),
    busiestHours: [...hours].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hour, sessions]) => ({ hourPHT: hour, sessions })),
    inventory: { titles: unavailable.includes("books") ? null : books.filter(book => !book.archived_at).length, copies: unavailable.includes("copies") || unavailable.includes("books") ? null : copies.filter(copy => bookById.has(copy.book_id) && !bookById.get(copy.book_id)?.archived_at).length, onShelf: unavailable.includes("copies") ? null : copies.filter(copy => copy.copy_status === "In-Shelf" && !bookById.get(copy.book_id)?.archived_at).length },
    quests: { enrollments: unavailable.includes("quests") ? null : enrollments.length, completed: unavailable.includes("quests") ? null : enrollments.filter(item => item.quest_status === "COMPLETED").length },
    rewards: [...rewardCounts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, redemptions]) => ({ name, redemptions })),
  };
}
