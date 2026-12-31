// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import assert from 'node:assert/strict';
// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import test from 'node:test';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as meeting from './meeting.ts';

function assertEnumContract(
  actual: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): void {
  assert.deepEqual(actual, expected);
  const values = Object.values(actual);
  assert.equal(new Set(values).size, values.length, 'enum values must be unique');
  for (const [key, value] of Object.entries(actual)) {
    assert.equal(value, key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase());
  }
}

test('meeting types preserve all supported gathering identifiers', () => {
  assertEnumContract(meeting.MeetingType, {
    Sunday: 'sunday',
    Prayer: 'prayer',
    SmallGroup: 'small_group',
    Gospel: 'gospel',
    Special: 'special',
  });
});

test('roster modes keep all, group, invite-list and open selection distinct', () => {
  assertEnumContract(meeting.RosterMode, {
    All: 'all',
    Groups: 'groups',
    InviteList: 'invite_list',
    Open: 'open',
  });
});

test('attendance statuses distinguish present, absent and leave', () => {
  assertEnumContract(meeting.AttendanceStatus, {
    Present: 'present',
    Absent: 'absent',
    Leave: 'leave',
  });
});

test('attendance methods preserve every channel including abbreviated quick_reg', () => {
  const { AttendanceMethod } = meeting;
  assert.deepEqual(AttendanceMethod, {
    Qr: 'qr',
    RollCall: 'roll_call',
    Self: 'self',
    Proxy: 'proxy',
    QuickRegistration: 'quick_reg',
  });
  const methods = Object.values(AttendanceMethod);
  assert.equal(new Set(methods).size, methods.length);
  for (const [key, value] of Object.entries(AttendanceMethod)) {
    const expected = key === 'QuickRegistration'
      ? 'quick_reg'
      : key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    assert.equal(value, expected);
  }
});

test('meeting series default is an eight-week positive bounded horizon', () => {
  const weeks = meeting.MEETING_SERIES_GENERATION_WEEKS;
  assert.equal(weeks, 8);
  assert.ok(Number.isSafeInteger(weeks));
  assert.ok(weeks > 0 && weeks <= 52, 'generation must stay within one year');
  const generatedOffsets = Array.from({ length: weeks }, (_, week) => week * 7);
  assert.equal(generatedOffsets[0], 0);
  assert.equal(generatedOffsets.at(-1), 49);
  assert.equal(new Set(generatedOffsets).size, weeks);
});

test('meeting QR tokens retain a one-minute short-lived TTL in seconds', () => {
  const seconds = meeting.MEETING_QR_TOKEN_TTL_SECONDS;
  assert.equal(seconds, 60);
  assert.ok(Number.isSafeInteger(seconds));
  assert.ok(seconds > 0 && seconds <= 5 * 60, 'QR tokens must expire within five minutes');
  assert.equal(seconds * 1_000, 60_000, 'TTL converts to one minute in milliseconds');
});
