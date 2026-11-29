import assert from "node:assert/strict";
import test from "node:test";
import { compactAnalytics, followUps, responseBudget } from "../lib/analytics-chat-policy.ts";

test("complex analysis retains a generous response budget", () => {
  assert.equal(responseBudget("Give a comprehensive overview and acquisition recommendations"), 1100);
  assert.equal(responseBudget("How many sessions today?"), 650);
});
test("payload compaction preserves evidence and marks omitted daily detail", () => {
  const evidence = { definitions: "Recorded sessions", sessions: 99, dailySessions: Array.from({ length: 60 }, (_, i) => ({ day: String(i), sessions: 1 })) };
  const result = compactAnalytics(evidence);
  assert.equal(result.sessions, 99);
  assert.equal(result.dailySessions, undefined);
  assert.equal(result.dailyTrendOmitted, true);
  assert.equal(evidence.dailySessions.length, 60);
});
test("follow-up output is bounded and ignores malformed provider values", () => {
  assert.deepEqual(followUps(["Compare last month?", null, "Compare last month?", "x".repeat(101), "Show inventory?"]), ["Compare last month?", "Show inventory?"]);
});
