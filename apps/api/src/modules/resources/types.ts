import type {
  BrokenResourceLinkReportDto,
  CreateResourceRequestDto,
  ResourceCardDto,
  ResourceLinkDto,
  ResourceListQueryDto,
  Role,
  UpdateResourceRequestDto,
  UUID,
} from '@pacams/shared';

export interface ResourceActor {
  roles: readonly Role[];
}

export interface ResourceListResponse {
  items: ResourceCardDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface BrokenResourceLinkListItem extends ResourceLinkDto {
  resourceTitle: string;
}

export interface ResourcesService {
  list(actor: ResourceActor, query: ResourceListQueryDto): Promise<ResourceListResponse>;
  get(actor: ResourceActor, id: UUID): Promise<ResourceCardDto>;
  create(input: CreateResourceRequestDto): Promise<ResourceCardDto>;
  update(id: UUID, input: UpdateResourceRequestDto): Promise<ResourceCardDto>;
  remove(id: UUID): Promise<void>;
  reportBroken(actor: ResourceActor, linkId: UUID): Promise<BrokenResourceLinkReportDto>;
  listBrokenReports(): Promise<BrokenResourceLinkListItem[]>;
}
