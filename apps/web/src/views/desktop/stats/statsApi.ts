import type {
  AttendanceStatus,
  AttendanceTrendStatsDto,
  ISODate,
  ISODateTime,
  MeetingType,
  UUID,
} from '@pacams/shared';

import { apiClient } from '@/api/client';

export interface AttendanceStatsQuery {
  from: ISODate;
  to: ISODate;
  type?: MeetingType;
  group?: UUID;
}

export interface AttendanceSummary {
  meetingCount: number;
  rosterCount: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  attendanceRate: number;
}

export interface GroupAttendanceStats extends AttendanceSummary {
  groupId: UUID;
  groupName: string;
}

export interface GroupAttendanceComparison {
  from: ISODate;
  to: ISODate;
  groups: GroupAttendanceStats[];
}

export interface PersonalAttendanceHistoryItem {
  meetingId: UUID;
  meetingTitle: string;
  scheduledAt: ISODateTime;
  status: AttendanceStatus;
}

export interface PersonalAttendanceStats extends AttendanceSummary {
  from: ISODate;
  to: ISODate;
  personId: UUID;
  displayName: string;
  history: PersonalAttendanceHistoryItem[];
}

export interface ConsecutiveAbsenceListItem {
  personId: UUID;
  displayName: string;
  consecutiveAbsences: number;
  lastMissedAt: ISODateTime;
}

export interface ConsecutiveAbsenceList {
  from: ISODate;
  to: ISODate;
  minimum: number;
  people: ConsecutiveAbsenceListItem[];
}

function buildStatsPath(path: string, query: AttendanceStatsQuery, minimum?: number): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.type) params.set('type', query.type);
  if (query.group) params.set('group', query.group);
  if (minimum !== undefined) params.set('minimum', String(minimum));
  return `${path}?${params.toString()}`;
}

export const statsApi = {
  attendanceTrend(query: AttendanceStatsQuery): Promise<AttendanceTrendStatsDto> {
    return apiClient.get<AttendanceTrendStatsDto>(buildStatsPath('/stats/attendance', query));
  },
  groupComparison(query: AttendanceStatsQuery): Promise<GroupAttendanceComparison> {
    return apiClient.get<GroupAttendanceComparison>(
      buildStatsPath('/stats/attendance/groups', query),
    );
  },
  consecutiveAbsences(query: AttendanceStatsQuery, minimum = 2): Promise<ConsecutiveAbsenceList> {
    return apiClient.get<ConsecutiveAbsenceList>(
      buildStatsPath('/stats/attendance/consecutive-absences', query, minimum),
    );
  },
  personalAttendance(
    personId: UUID,
    query: AttendanceStatsQuery,
    showError = true,
  ): Promise<PersonalAttendanceStats> {
    return apiClient.get<PersonalAttendanceStats>(
      buildStatsPath(`/stats/attendance/people/${encodeURIComponent(personId)}`, query),
      { showError },
    );
  },
};
