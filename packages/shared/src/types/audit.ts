import type { ISODateTime, UUID } from './common';

export interface AuditEvent {
  id: UUID;
  actorUserId: UUID;
  action: string;
  entity: string;
  entityId: UUID;
  field: string | null;
  ip: string;
  createdAt: ISODateTime;
}
