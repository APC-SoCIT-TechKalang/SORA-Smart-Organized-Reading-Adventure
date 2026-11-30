import assert from "node:assert/strict";
import test from "node:test";
import { loadAnalytics, resolvePeriod } from "../lib/admin-analytics.ts";

test("analytics periods use Manila calendar days and preserve follow-up context", () => {
  const month = resolvePeriod("What happened last month?", []);
  assert.equal(month.label, "Previous month");
  assert.equal(month.start.slice(8), "01");
  assert.equal(month.end.slice(8), "01");
  assert.ok(month.start < month.end);
  const followUp = resolvePeriod("How about that period?", [{ role: "user", content: "What happened last month?" }]);
  assert.deepEqual(followUp, month);
});

test('active rankings retain all eligible activity and exclude archived books while historical totals survive', async () => {
  const previous = process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT;
  // An obsolete deployment setting must no longer hide recorded activity.
  process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT = '2030-01-01T00:00:00+08:00';
  const books = [
    {book_id:1, title:'Future Story 1', series_name:'Future Story', volume_number:1, book_type:'Manga', archived_at:null, book_genre:'action, fantasy'},
    {book_id:2, title:'Archived Story', archived_at:'2026-12-01', book_genre:'Horror'},
    {book_id:3, title:'Unread Story', archived_at:null, book_genre:'Sports'},
  ];
  const session = (id: number, copy: number, start: string) => ({session_id:id,copy_id:copy,user_id:'reader',borrow_date:start,return_date:new Date(Date.parse(start)+60000).toISOString()});
  const rows: Record<string, unknown[]> = { books, book_copies:[{copy_id:1,book_id:1,copy_status:'In-Shelf'},{copy_id:2,book_id:2,copy_status:'In-Shelf'}], sessions:[session(1,1,'2026-11-30T15:00:00Z'),session(2,1,'2026-12-01T01:00:00Z'),session(3,2,'2026-12-01T02:00:00Z')], user_quests:[], redemptions:[] };
  const client = {schema:() => ({from:(table: string) => {
    const query = {select:() => query, order:() => query, gte:() => query, lt:() => query,
      neq:async () => ({count:0,error:null}), range:async () => ({data:rows[table],error:null})};
    return query;
  }})};
  try {
    const result = await loadAnalytics(client as unknown as Parameters<typeof loadAnalytics>[0], {start:'2026-11-01',end:'2027-01-01',label:'Test'});
    assert.equal(result.sessions, 3);
    assert.equal(result.readingMinutes, 3);
    assert.equal(result.mostUsed[0].sessions, 2);
    assert.equal(result.mostUsed[0].title, 'Future Story, Vol. 1');
    assert.equal(result.leastUsed[0].id, 3);
    assert.ok(!result.genres.some(item => item.genre === 'Horror'));
    assert.equal(result.inventory.onShelf, 1);
    books[1].archived_at = null;
    const restored = await loadAnalytics(client as unknown as Parameters<typeof loadAnalytics>[0], {start:'2026-11-01',end:'2027-01-01',label:'Test'});
    assert.equal(restored.mostUsed.find(book => book.id === 2)?.sessions, 1);
    assert.ok(restored.genres.some(item => item.genre === 'Horror'));
    assert.equal(restored.sessions, 3);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT;
    else process.env.NEXT_PUBLIC_ANALYTICS_BASELINE_AT = previous;
  }
});

test("custom range rejects future and overly broad client input", () => {
  const fallback = resolvePeriod("Summarize", []);
  assert.deepEqual(resolvePeriod("Summarize", [], { from: "2020-01-01", to: "2030-01-01" }), fallback);
  assert.deepEqual(resolvePeriod("Summarize", [], { from: "2020-01-01", to: "2022-01-01" }), fallback);
});
