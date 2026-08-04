import {
  AttendanceStatus,
  type AttendanceTrendPointDto,
  type AttendanceTrendStatsDto,
  type ISODate,
} from '@pacams/shared';

import type {
  AttendanceFact,
  AttendanceSummary,
  ConsecutiveAbsenceListItem,
  GroupAttendanceFact,
  GroupAttendanceStats,
  PersonalAttendanceHistoryItem,
} from './types';

function eligibleFacts<T extends AttendanceFact>(facts: readonly T[]): T[] {
  return facts.filter((fact) => fact.meetingStatus === 'done' && fact.expected !== false);
}

function effectiveStatus(fact: AttendanceFact): AttendanceStatus {
  return fact.attendanceStatus === AttendanceStatus.Present ||
    fact.attendanceStatus === AttendanceStatus.Leave
    ? fact.attendanceStatus
    : AttendanceStatus.Absent;
}

function attendanceRate(presentCount: number, absentCount: number): number {
  const countable = presentCount + absentCount;
  return countable === 0 ? 0 : Math.round((presentCount / countable) * 10_000) / 100;
}

function uniqueFacts<T extends AttendanceFact>(facts: readonly T[]): T[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = `${fact.meetingId}:${fact.personId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function summarizeAttendance(facts: readonly AttendanceFact[]): AttendanceSummary {
  const eligible = uniqueFacts(eligibleFacts(facts));
  const statuses = eligible.map(effectiveStatus);
  const presentCount = statuses.filter((status) => status === AttendanceStatus.Present).length;
  const absentCount = statuses.filter((status) => status === AttendanceStatus.Absent).length;
  const leaveCount = statuses.filter((status) => status === AttendanceStatus.Leave).length;

  return {
    meetingCount: new Set(eligible.map((fact) => fact.meetingId)).size,
    rosterCount: eligible.length,
    presentCount,
    absentCount,
    leaveCount,
    attendanceRate: attendanceRate(presentCount, absentCount),
  };
}

function weekStart(value: string): ISODate {
  const date = new Date(value);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - (day === 0 ? 6 : day - 1));
  return date.toISOString().slice(0, 10);
}

export function calculateAttendanceTrend(
  facts: readonly AttendanceFact[],
  from: ISODate,
  to: ISODate,
): AttendanceTrendStatsDto {
  const weeks = new Map<ISODate, AttendanceFact[]>();

  for (const fact of eligibleFacts(facts)) {
    const date = weekStart(fact.scheduledAt);
    const entries = weeks.get(date) ?? [];
    entries.push(fact);
    weeks.set(date, entries);
  }

  const points = [...weeks.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map<AttendanceTrendPointDto>(([date, entries]) => ({
      date,
      ...summarizeAttendance(entries),
    }));

  return { from, to, points };
}

export function calculateGroupComparison(
  facts: readonly GroupAttendanceFact[],
  groups: readonly { id: string; name: string }[],
): GroupAttendanceStats[] {
  return groups
    .map<GroupAttendanceStats>((group) => ({
      groupId: group.id,
      groupName: group.name,
      ...summarizeAttendance(facts.filter((fact) => fact.groupId === group.id)),
    }))
    .sort(
      (left, right) =>
        right.attendanceRate - left.attendanceRate ||
        left.groupName.localeCompare(right.groupName, 'zh-Hans-CN'),
    );
}

export function personalAttendanceHistory(
  facts: readonly AttendanceFact[],
): PersonalAttendanceHistoryItem[] {
  return uniqueFacts(eligibleFacts(facts))
    .sort(
      (left, right) =>
        right.scheduledAt.localeCompare(left.scheduledAt) ||
        right.meetingId.localeCompare(left.meetingId),
    )
    .map((fact) => ({
      meetingId: fact.meetingId,
      meetingTitle: fact.meetingTitle,
      scheduledAt: fact.scheduledAt,
      status: effectiveStatus(fact),
    }));
}

export function calculateConsecutiveAbsences(
  facts: readonly AttendanceFact[],
  minimum = 2,
): ConsecutiveAbsenceListItem[] {
  const byPerson = new Map<string, AttendanceFact[]>();

  for (const fact of uniqueFacts(eligibleFacts(facts))) {
    const entries = byPerson.get(fact.personId) ?? [];
    entries.push(fact);
    byPerson.set(fact.personId, entries);
  }

  const result: ConsecutiveAbsenceListItem[] = [];
  for (const entries of byPerson.values()) {
    entries.sort(
      (left, right) =>
        right.scheduledAt.localeCompare(left.scheduledAt) ||
        right.meetingId.localeCompare(left.meetingId),
    );
    let consecutiveAbsences = 0;

    for (const entry of entries) {
      if (effectiveStatus(entry) !== AttendanceStatus.Absent) break;
      consecutiveAbsences += 1;
    }

    const latest = entries[0];
    if (latest && consecutiveAbsences >= minimum) {
      result.push({
        personId: latest.personId,
        displayName: latest.displayName,
        consecutiveAbsences,
        lastMissedAt: latest.scheduledAt,
      });
    }
  }

  return result.sort(
    (left, right) =>
      right.consecutiveAbsences - left.consecutiveAbsences ||
      left.displayName.localeCompare(right.displayName, 'zh-Hans-CN'),
  );
}
