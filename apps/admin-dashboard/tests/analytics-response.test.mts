import assert from "node:assert/strict";
import test from "node:test";
import { buildPresentation } from "../lib/analytics-response.ts";
const book = (id: number, format = "Manga") => ({ id, title: `Catalog ${id}`, author: "Stored creator", volume: id, cover: null, format, sessions: id, copies: 2 });
const evidence = { mostUsed: [book(5), book(4), book(3, "Light Novel")], leastUsed: [book(1), book(2)], sessions: 15, uniqueReaders: 3, readingMinutes: 80, unavailable: [] as string[] };
test("ranking cards use verified rows, counts and format rather than AI book values", () => {
  const result = buildPresentation({ bookMode: "most", format: "Light Novel", books: [{ title: "Invented" }] }, evidence);
  assert.deepEqual(result.books.map(row => row.id), [3]);
  assert.equal(result.books[0].sessions, 3);
  assert.equal(result.metrics.length, 0);
});
test("least activity ordering and acquisition caution remain explicit", () => {
  assert.deepEqual(buildPresentation({ bookMode: "least" }, evidence).books.map(row => row.id), [1, 2]);
  assert.match(buildPresentation({ bookMode: "acquisition" }, evidence).note, /not proven/);
});
test("general answers show KPIs; missing dependencies suppress misleading cards", () => {
  assert.equal(buildPresentation({}, evidence).metrics.length, 3);
  assert.equal(buildPresentation({ bookMode: "most" }, { ...evidence, unavailable: ["sessions"] }).books.length, 0);
  assert.deepEqual(buildPresentation({ actions: [null, {}, { title: "Try", explanation: "Display books" }] }, evidence).actions, [{ title: "Try", explanation: "Display books" }]);
});
