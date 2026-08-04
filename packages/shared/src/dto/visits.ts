import type { ISODate, UUID, Visit } from '../types';

export interface VisitFollowUpInputDto {
  note: string;
  at: ISODate | null;
}

export interface CreateVisitRequestDto {
  occurredAt: ISODate;
  summary: string;
  subjectIds: UUID[];
  workerIds: UUID[];
  tags: string[];
  followUp?: VisitFollowUpInputDto | null;
}

export interface VisitSubjectDto {
  personId: UUID;
  displayName: string;
}

export interface VisitWorkerDto {
  userId: UUID;
  displayName: string;
}

export interface VisitDto extends Visit {
  subjects: VisitSubjectDto[];
  workers: VisitWorkerDto[];
}

export interface VisitFollowUpListItemDto {
  visitId: UUID;
  occurredAt: ISODate;
  summary: string;
  tags: string[];
  followUpNote: string;
  followUpAt: ISODate | null;
  isOverdue: boolean;
  subjects: VisitSubjectDto[];
  workers: VisitWorkerDto[];
}
