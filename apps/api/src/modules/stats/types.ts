import type {
  AttendanceStatus,
  AttendanceTrendStatsDto,
  ISODate,
  ISODateTime,
  MeetingStatus,
  MeetingType,
  Role,
  UUID,
} from '@pacams/shared';

export interface StatsActor {
  roles: readonly Role[];
  assignments: readonly {
    role: Role;
    scopeType: string | null;
    scopeId: UUID | null;
  }[];
}

export interface AttendanceStatsQuery {
  from: ISODate;
  to: ISODate;
  type?: MeetingType;
  group?: UUID;
}

export interface ConsecutiveAbsenceQuery extends AttendanceStatsQuery {
  minimum?: number;
}

export interface AttendanceFact {
  meetingId: UUID;
  meetingTitle: string;
  meetingStatus: MeetingStatus;
  scheduledAt: ISODateTime;
  personId: UUID;
  displayName: string;
  attendanceStatus: AttendanceStatus | null;
  expected?: boolean;
}

export interface GroupAttendanceFact extends AttendanceFact {
  groupId: UUID;
  groupName: string;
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

export interface StatsService {
  attendanceTrend(actor: StatsActor, query: AttendanceStatsQuery): Promise<AttendanceTrendStatsDto>;
  groupComparison(
    actor: StatsActor,
    query: AttendanceStatsQuery,
  ): Promise<GroupAttendanceComparison>;
  personalAttendance(
    actor: StatsActor,
    personId: UUID,
    query: AttendanceStatsQuery,
  ): Promise<PersonalAttendanceStats>;
  consecutiveAbsences(
    actor: StatsActor,
    query: ConsecutiveAbsenceQuery,
  ): Promise<ConsecutiveAbsenceList>;
}
