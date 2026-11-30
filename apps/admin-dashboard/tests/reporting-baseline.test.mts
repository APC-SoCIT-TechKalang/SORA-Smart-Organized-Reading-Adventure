import test from 'node:test';
import assert from 'node:assert/strict';
import { afterReportingBaseline, inManilaMonth } from '../../../shared/reporting-baseline.ts';

test('a reporting baseline excludes old activity and includes its exact boundary', () => {
  const boundary = '2026-12-01T00:00:00+08:00';
  assert.equal(afterReportingBaseline('2026-11-30T15:59:59Z', boundary), false);
  assert.equal(afterReportingBaseline('2026-11-30T16:00:00Z', boundary), true);
  assert.equal(afterReportingBaseline('2026-11-01T00:00:00Z'), true);
});
test('monthly activity uses Manila boundaries independently of browser timezone', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.equal(inManilaMonth('2026-11-30T16:00:00Z', now), true);
  assert.equal(inManilaMonth('2026-11-30T15:59:59Z', now), false);
});
