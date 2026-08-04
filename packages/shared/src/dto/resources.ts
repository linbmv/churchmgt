import type { ResourceLinkKind, ResourceType } from '../constants';
import type {
  ISODate,
  ISODateTime,
  Resource,
  ResourceLink,
  ResourceVisibility,
  UUID,
} from '../types';

export interface ResourceLinkInputDto {
  id?: UUID;
  kind: ResourceLinkKind;
  url: string;
  label?: string | null;
}

export type ResourceLinkDto = ResourceLink;

export interface CreateResourceRequestDto {
  title: string;
  resourceType: ResourceType;
  speakerAuthor?: string | null;
  resourceDate?: ISODate | null;
  scripture?: string | null;
  summary?: string | null;
  tags?: string[];
  visibility?: ResourceVisibility;
  meetingId?: UUID | null;
  links?: ResourceLinkInputDto[];
}

export interface UpdateResourceRequestDto {
  title?: string;
  resourceType?: ResourceType;
  speakerAuthor?: string | null;
  resourceDate?: ISODate | null;
  scripture?: string | null;
  summary?: string | null;
  tags?: string[];
  visibility?: ResourceVisibility;
  meetingId?: UUID | null;
  links?: ResourceLinkInputDto[];
}

export interface ResourceCardDto extends Resource {
  links: ResourceLinkDto[];
}

export interface ResourceListQueryDto {
  q?: string;
  type?: ResourceType;
  speaker?: string;
  scripture?: string;
  tag?: string;
  from?: ISODate;
  to?: ISODate;
  visibility?: ResourceVisibility;
  meeting?: UUID;
  page?: number;
  pageSize?: number;
}

export interface BrokenResourceLinkReportDto {
  resourceId: UUID;
  linkId: UUID;
  brokenReportedAt: ISODateTime;
}

export type ReportBrokenResourceLinkResponseDto = BrokenResourceLinkReportDto;
