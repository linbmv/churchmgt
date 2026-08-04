import type { ResourceLinkKind, ResourceType } from '../constants';
import type { ISODate, ISODateTime, UUID } from './common';

export type ResourceVisibility = 'all' | 'workers';

export interface Resource {
  id: UUID;
  title: string;
  resourceType: ResourceType;
  speakerAuthor: string | null;
  resourceDate: ISODate | null;
  scripture: string | null;
  summary: string | null;
  tags: string[];
  visibility: ResourceVisibility;
  meetingId: UUID | null;
}

export interface ResourceLink {
  id: UUID;
  resourceId: UUID;
  kind: ResourceLinkKind;
  url: string;
  label: string | null;
  brokenReportedAt: ISODateTime | null;
}
