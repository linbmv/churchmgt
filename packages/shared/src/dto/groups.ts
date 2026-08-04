import type { GroupKind } from '../constants';
import type { GroupMemberRole, UUID } from '../types';

export interface GroupTreeNodeDto {
  id: UUID;
  name: string;
  kind: GroupKind;
  parentId: UUID | null;
  status: string;
  memberCount: number;
  children: GroupTreeNodeDto[];
}

export interface AddGroupMemberRequestDto {
  personId: UUID;
}

export interface RemoveGroupMemberRequestDto {
  personId: UUID;
}

export interface SetGroupLeaderRequestDto {
  personId: UUID;
}

export interface GroupMemberOperationResponseDto {
  groupId: UUID;
  personId: UUID;
  memberRole: GroupMemberRole;
}
