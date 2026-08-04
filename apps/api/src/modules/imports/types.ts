import type {
  ContactImportConfirmRequestDto,
  ContactImportPreviewRowDto,
  ContactImportRowDto,
  ContactExportRequestDto,
  DuplicateDetectionRule,
  UUID,
} from '@pacams/shared';

export interface ParsedContactImportRow {
  rowNumber: number;
  data: ContactImportRowDto;
  validationErrors: string[];
}

export interface ContactImportPreviewResponse {
  duplicateDetectionRule: DuplicateDetectionRule;
  rows: ContactImportPreviewRowDto[];
}

export interface ContactImportConfirmRequest extends ContactImportConfirmRequestDto {
  defaultGroupId?: UUID;
}

export interface ContactImportConfirmResponse {
  importedCount: number;
  skippedCount: number;
  contactIds: UUID[];
}

export interface ContactImportService {
  preview(
    rows: readonly ParsedContactImportRow[],
    duplicateDetectionRule: DuplicateDetectionRule,
  ): Promise<ContactImportPreviewResponse>;
  confirm(request: ContactImportConfirmRequest): Promise<ContactImportConfirmResponse>;
}

export interface ContactWorkbookCodec {
  parse(input: Buffer): Promise<ParsedContactImportRow[]>;
  writeExport(rows: readonly ContactExportWorkbookRow[]): Promise<Buffer>;
}

export type ContactExportWorkbookRow = Record<string, string | null>;

export interface ContactExportResult {
  rows: ContactExportWorkbookRow[];
  auditEventId: UUID;
}

export interface ContactExportService {
  exportContacts(
    actorUserId: UUID,
    ip: string,
    request: ContactExportRequestDto,
  ): Promise<ContactExportResult>;
}
