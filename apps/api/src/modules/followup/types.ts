import type { FollowupStage, ISODateTime, Role, UUID } from '@pacams/shared';

export interface FollowupActor {
  userId: UUID;
  roles: readonly Role[];
  ip: string;
}

export interface FollowupBoardQuery {
  groupId?: UUID;
}

export interface FollowupWorkerDto {
  userId: UUID | null;
  displayName: string;
}

export interface FollowupPersonDto {
  personId: UUID;
  displayName: string;
  stage: FollowupStage;
  dwellDays: number;
  stageChangedAt: ISODateTime | null;
  responsibleWorkers: FollowupWorkerDto[];
  groupNames: string[];
}

export interface FollowupStageColumnDto {
  stage: FollowupStage;
  count: number;
  people: FollowupPersonDto[];
}

export interface FollowupBoardDto {
  stages: FollowupStageColumnDto[];
  total: number;
}

export interface OverdueFollowupDto extends FollowupPersonDto {
  thresholdDays: number | null;
  overdueDays: number | null;
}

export interface OverdueFollowupListDto {
  items: OverdueFollowupDto[];
}

export interface FollowupService {
  board(actor: FollowupActor, query: FollowupBoardQuery): Promise<FollowupBoardDto>;
  overdue(actor: FollowupActor): Promise<OverdueFollowupListDto>;
  updateStage(actor: FollowupActor, personId: UUID, stage: FollowupStage): Promise<void>;
}
