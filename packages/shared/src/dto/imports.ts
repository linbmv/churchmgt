import type { DuplicateDetectionRule, PersonType } from '../constants';
import type { ISODate, UUID } from '../types';

export interface ContactImportRowDto {
  displayName: string;
  gender: string | null;
  personType: PersonType;
  birthDate: ISODate | null;
  phone: string | null;
  phoneLabel: string | null;
  email: string | null;
  address: string | null;
  addressDetail: string | null;
  groupNames: string[];
  baptismDate: ISODate | null;
  salvationSummary: string | null;
  spiritualStatus: string | null;
  notes: string | null;
}

export interface ContactImportDuplicateMatchDto {
  contactId: UUID;
  displayName: string;
  birthDate: ISODate | null;
}

export interface ContactImportPreviewRowDto {
  rowNumber: number;
  data: ContactImportRowDto;
  isDuplicate: boolean;
  duplicateDetectionRule: DuplicateDetectionRule;
  duplicateMatches: ContactImportDuplicateMatchDto[];
  validationErrors: string[];
}

export type ContactImportRowAction = 'import' | 'skip';

export interface ContactImportConfirmRowDto {
  rowNumber: number;
  data: ContactImportRowDto;
  action: ContactImportRowAction;
}

export interface ContactImportConfirmRequestDto {
  duplicateDetectionRule: DuplicateDetectionRule;
  rows: ContactImportConfirmRowDto[];
}

export interface ContactExportRequestDto {
  q?: string;
  group?: UUID;
  type?: PersonType;
  contactIds?: UUID[];
}
