// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import assert from 'node:assert/strict';
// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import test from 'node:test';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { FOLLOWUP_STAGES } from './followup-stages.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { PRAYER_VISIBILITIES } from './prayer-constants.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as schedule from './schedule-constants.ts';

function assertValueSet(actual: readonly string[], expected: readonly string[]): void {
  assert.deepEqual([...actual].sort(), [...expected].sort());
  assert.equal(new Set(actual).size, actual.length, 'wire values must be unique');
  for (const value of actual) {
    assert.match(value, /^[a-z]+(?:_[a-z]+)*$/, 'wire values use lowercase snake_case');
  }
}

test('follow-up stages preserve the ordered journey and distinct inactive state', () => {
  const expected = ['new_contact', 'contacted', 'attending', 'baptized', 'member', 'inactive'];
  assertValueSet(FOLLOWUP_STAGES, expected);
  assert.deepEqual(FOLLOWUP_STAGES, expected);
});

test('prayer visibility covers all, group and workers without duplicate scopes', () => {
  assertValueSet(PRAYER_VISIBILITIES, ['all', 'group', 'workers']);
});

test('service types cover Sunday morning, Friday prayer and special services', () => {
  assertValueSet(schedule.SERVICE_TYPES, ['sunday_morning', 'friday_prayer', 'special']);
});

test('swap statuses keep pending, approval and rejection distinct', () => {
  assertValueSet(schedule.SWAP_STATUSES, ['pending', 'approved', 'rejected']);
});

test('schedule statuses keep pending, confirmation and completed swap distinct', () => {
  assertValueSet(schedule.SCHEDULE_STATUSES, ['pending', 'confirmed', 'swapped']);
});

test('swap decisions and schedule lifecycle share only the pending wire value', () => {
  const swapStatuses: ReadonlySet<string> = new Set(schedule.SWAP_STATUSES);
  const overlap = schedule.SCHEDULE_STATUSES.filter((status) => swapStatuses.has(status));
  assert.deepEqual(overlap, ['pending']);
});
