import type { GroupKind } from '../constants';
import type { ISODate, UUID } from './common';

export type GroupMemberRole = 'leader' | 'member';

export interface Group {
  id: UUID;
  kind: GroupKind;
  name: string;
  parentId: UUID | null;
  status: string;
}

export interface GroupMembership {
  groupId: UUID;
  personId: UUID;
  memberRole: GroupMemberRole;
  validFrom: ISODate;
  validTo: ISODate | null;
}
