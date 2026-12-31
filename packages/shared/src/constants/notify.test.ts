// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import assert from 'node:assert/strict';
// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import test from 'node:test';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as notify from './notify.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { MEETING_QR_TOKEN_TTL_SECONDS } from './meeting.ts';

test('reminder types preserve birthday, absence and the 24-hour meeting channel', () => {
  assert.deepEqual(notify.ReminderType, {
    Birthday: 'birthday',
    Absence: 'absence',
    Meeting24h: 'meeting_24h',
  });
  const types = Object.values(notify.ReminderType);
  assert.equal(new Set(types).size, types.length);
  for (const [key, value] of Object.entries(notify.ReminderType)) {
    assert.equal(value, key.replace(/([a-z])([A-Z0-9])/g, '$1_$2').toLowerCase());
  }
  assert.equal(
    notify.ReminderType.Meeting24h,
    `meeting_${notify.MEETING_REMINDER_LEAD_HOURS}h`,
  );
});

test('birthday reminders have a three-day positive lead within one week', () => {
  const days = notify.BIRTHDAY_REMINDER_LEAD_DAYS;
  assert.equal(days, 3);
  assert.ok(Number.isSafeInteger(days));
  assert.ok(days > 0 && days <= 7);
});

test('absence reminders require two missed meetings rather than a single miss', () => {
  const threshold = notify.ABSENCE_REMINDER_THRESHOLD;
  assert.equal(threshold, 2);
  assert.ok(Number.isSafeInteger(threshold));
  assert.ok(threshold >= 2 && threshold <= 4, 'threshold is a count, not a time duration');
});

test('meeting reminders lead by exactly one day and outlast the QR token lifetime', () => {
  const hours = notify.MEETING_REMINDER_LEAD_HOURS;
  assert.equal(hours, 24);
  assert.ok(Number.isSafeInteger(hours));
  assert.ok(hours > 0 && hours <= 7 * 24);
  assert.equal(hours / 24, 1);
  assert.ok(hours * 60 * 60 > MEETING_QR_TOKEN_TTL_SECONDS);
});

test('trash retention is a positive thirty-day window longer than reminder leads', () => {
  const days = notify.TRASH_RETENTION_DAYS;
  assert.equal(days, 30);
  assert.ok(Number.isSafeInteger(days));
  assert.ok(days > 0 && days <= 365);
  assert.ok(days > notify.BIRTHDAY_REMINDER_LEAD_DAYS);
  assert.ok(days * 24 > notify.MEETING_REMINDER_LEAD_HOURS);
});
