import type {
  CreateVisitRequestDto,
  ISODate,
  Role,
  UUID,
  VisitDto,
  VisitFollowUpInputDto,
  VisitFollowUpListItemDto,
} from '@pacams/shared';

export interface VisitActor {
  userId: UUID;
  roles: readonly Role[];
}

export interface VisitListQuery {
  person?: UUID;
  from?: ISODate;
  to?: ISODate;
}

export interface UpdateVisitRequest {
  occurredAt?: ISODate;
  summary?: string;
  subjectIds?: UUID[];
  workerIds?: UUID[];
  tags?: string[];
  followUp?: VisitFollowUpInputDto | null;
}

export interface VisitsService {
  list(actor: VisitActor, query: VisitListQuery): Promise<VisitDto[]>;
  followUps(actor: VisitActor): Promise<VisitFollowUpListItemDto[]>;
  create(actor: VisitActor, input: CreateVisitRequestDto): Promise<VisitDto>;
  update(actor: VisitActor, id: UUID, input: UpdateVisitRequest): Promise<VisitDto>;
  remove(actor: VisitActor, id: UUID): Promise<void>;
}
