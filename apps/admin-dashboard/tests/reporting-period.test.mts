import test from 'node:test';
import assert from 'node:assert/strict';
import { inManilaMonth } from '../../../shared/reporting-period.ts';

test('monthly activity uses Manila boundaries independently of browser timezone', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.equal(inManilaMonth('2026-11-30T16:00:00Z', now), true);
  assert.equal(inManilaMonth('2026-11-30T15:59:59Z', now), false);
});
