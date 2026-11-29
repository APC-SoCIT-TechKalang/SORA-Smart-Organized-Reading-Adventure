import assert from "node:assert/strict";
import test from "node:test";
import { resolvePeriod } from "../lib/admin-analytics.ts";

test("analytics periods use Manila calendar days and preserve follow-up context", () => {
  const month = resolvePeriod("What happened last month?", []);
  assert.equal(month.label, "Previous month");
  assert.equal(month.start.slice(8), "01");
  assert.equal(month.end.slice(8), "01");
  assert.ok(month.start < month.end);
  const followUp = resolvePeriod("How about that period?", [{ role: "user", content: "What happened last month?" }]);
  assert.deepEqual(followUp, month);
});

test("custom range rejects future and overly broad client input", () => {
  const fallback = resolvePeriod("Summarize", []);
  assert.deepEqual(resolvePeriod("Summarize", [], { from: "2020-01-01", to: "2030-01-01" }), fallback);
  assert.deepEqual(resolvePeriod("Summarize", [], { from: "2020-01-01", to: "2022-01-01" }), fallback);
});
