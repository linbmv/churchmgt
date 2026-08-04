import type { AttendanceMethod, AttendanceStatus, MeetingType, RosterMode } from '../constants';
import type { ISODateTime, UUID } from './common';

export type RecurrenceFrequency = 'weekly' | 'monthly';
export type MeetingStatus = 'planned' | 'ongoing' | 'done' | 'cancelled';
export type MeetingRosterSource = 'group' | 'invited' | 'walk_in';

export interface MeetingRecurrence {
  freq: RecurrenceFrequency;
  interval?: number;
  day?: number;
  time: string;
}

export interface MeetingSeries {
  id: UUID;
  name: string;
  meetingType: MeetingType;
  recurrence: MeetingRecurrence;
  location: string | null;
  targetGroupIds: UUID[];
  active: boolean;
}

export interface Meeting {
  id: UUID;
  seriesId: UUID | null;
  meetingType: MeetingType;
  title: string;
  scheduledAt: ISODateTime;
  location: string | null;
  speaker: string | null;
  scripture: string | null;
  theme: string | null;
  rosterMode: RosterMode;
  status: MeetingStatus;
}

export interface MeetingRoster {
  meetingId: UUID;
  personId: UUID;
  source: MeetingRosterSource;
}

export interface Attendance {
  id: UUID;
  meetingId: UUID;
  personId: UUID;
  status: AttendanceStatus;
  method: AttendanceMethod;
  checkedInAt: ISODateTime | null;
  recordedBy: UUID;
  onBehalfOf: UUID | null;
  idempotencyKey: string;
}
