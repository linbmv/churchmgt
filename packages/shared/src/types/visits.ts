import type { ISODate, UUID } from './common';

export interface Visit {
  id: UUID;
  occurredAt: ISODate;
  summary: string;
  tags: string[];
  followUpNote: string | null;
  followUpAt: ISODate | null;
  createdBy: UUID;
}

export interface VisitSubject {
  visitId: UUID;
  personId: UUID;
}

export interface VisitWorker {
  visitId: UUID;
  userId: UUID;
}
