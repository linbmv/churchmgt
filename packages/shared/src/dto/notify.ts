import type { ReminderType } from '../constants';
import type { AuditEvent, ISODate, ISODateTime, UUID } from '../types';

export interface ReminderBaseDto {
  id: string;
  type: ReminderType;
  title: string;
  message: string;
  remindAt: ISODateTime;
}

export interface BirthdayReminderDto extends ReminderBaseDto {
  type: typeof ReminderType.Birthday;
  personId: UUID;
  displayName: string;
  birthday: ISODate;
  daysUntil: number;
  groupIds: UUID[];
}

export interface AbsenceReminderDto extends ReminderBaseDto {
  type: typeof ReminderType.Absence;
  personId: UUID;
  displayName: string;
  consecutiveAbsences: number;
  lastMeetingAt: ISODateTime | null;
  groupIds: UUID[];
}

export interface Meeting24hReminderDto extends ReminderBaseDto {
  type: typeof ReminderType.Meeting24h;
  meetingId: UUID;
  meetingTitle: string;
  scheduledAt: ISODateTime;
  location: string | null;
}

export type ReminderItemDto = BirthdayReminderDto | AbsenceReminderDto | Meeting24hReminderDto;

export interface ReminderListResponseDto {
  items: ReminderItemDto[];
}

export interface TrashItemDto {
  id: UUID;
  entity: string;
  entityId: UUID;
  displayName: string;
  deletedAt: ISODateTime;
  purgeAt: ISODateTime;
}

export interface RestoreTrashItemResponseDto {
  id: UUID;
  entity: string;
  entityId: UUID;
  restoredAt: ISODateTime;
}

export interface AuditQueryDto {
  entity?: string;
  actor?: UUID;
  action?: string;
  from?: ISODate;
  to?: ISODate;
  page?: number;
  pageSize?: number;
}

export interface AuditListResponseDto {
  items: AuditEvent[];
  page: number;
  pageSize: number;
  total: number;
}
