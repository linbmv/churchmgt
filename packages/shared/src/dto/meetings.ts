import type {
  AttendanceMethod,
  AttendanceStatus,
  MeetingType,
  PersonType,
  RosterMode,
} from '../constants';
import type {
  ISODate,
  ISODateTime,
  Meeting,
  MeetingRosterSource,
  MeetingSeries,
  RecurrenceFrequency,
  UUID,
} from '../types';
import type { CheckInRequestDto, CheckInResponseDto } from './attendance';

export interface MeetingRecurrenceDto {
  freq: RecurrenceFrequency;
  interval?: number;
  day?: number;
  time: string;
}

export interface CreateMeetingSeriesRequestDto {
  name: string;
  meetingType: MeetingType;
  recurrence: MeetingRecurrenceDto;
  location?: string | null;
  targetGroupIds?: UUID[];
  active?: boolean;
}

export type MeetingSeriesDto = MeetingSeries;
export type MeetingDto = Meeting;

export interface MeetingSeriesCreationResponseDto {
  series: MeetingSeriesDto;
  meetings: MeetingDto[];
}

export interface CreateMeetingRequestDto {
  meetingType: MeetingType;
  title: string;
  scheduledAt: ISODateTime;
  location?: string | null;
  speaker?: string | null;
  scripture?: string | null;
  theme?: string | null;
  rosterMode: RosterMode;
  targetGroupIds?: UUID[];
  inviteeIds?: UUID[];
}

export interface MeetingHistoryQueryDto {
  from?: ISODate;
  to?: ISODate;
  type?: MeetingType;
  group?: UUID;
  speaker?: string;
  person?: UUID;
}

export type MeetingListQueryDto = MeetingHistoryQueryDto;

export interface MeetingListItemDto extends Meeting {
  rosterCount: number;
  presentCount: number;
}

export interface MeetingRosterRowDto {
  personId: UUID;
  displayName: string;
  personType: PersonType;
  groupIds: UUID[];
  source: MeetingRosterSource;
  attendanceId: UUID | null;
  attendanceStatus: AttendanceStatus | null;
  attendanceMethod: AttendanceMethod | null;
  checkedInAt: ISODateTime | null;
  recordedBy: UUID | null;
  onBehalfOf: UUID | null;
}

export interface MeetingRosterResponseDto {
  meeting: MeetingDto;
  rows: MeetingRosterRowDto[];
}

export type MeetingCheckInRequestDto = CheckInRequestDto;
export type MeetingCheckInResponseDto = CheckInResponseDto;

export interface MeetingQrTokenResponseDto {
  meetingId: UUID;
  token: string;
  expiresAt: ISODateTime;
  expiresInSeconds: number;
}

export interface QuickRegistrationRequestDto {
  names: string[];
}

export type QuickRegRequestDto = QuickRegistrationRequestDto;

export interface QuickRegistrationResultDto {
  personId: UUID;
  displayName: string;
  attendanceId: UUID;
}

export interface QuickRegistrationResponseDto {
  registrations: QuickRegistrationResultDto[];
}

export interface MeetingStatsDto {
  meetingId: UUID;
  rosterCount: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  attendanceRate: number;
  methodCounts: Record<AttendanceMethod, number>;
}

export interface AttendanceTrendQueryDto {
  from: ISODate;
  to: ISODate;
  type?: MeetingType;
  group?: UUID;
  person?: UUID;
}

export interface AttendanceTrendPointDto {
  date: ISODate;
  meetingCount: number;
  rosterCount: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  attendanceRate: number;
}

export interface AttendanceTrendStatsDto {
  from: ISODate;
  to: ISODate;
  points: AttendanceTrendPointDto[];
}
