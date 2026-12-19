import {
  CONTACT_IMPORT_COLUMN_MAP,
  CONTACT_IMPORT_FIELD_HEADER_MAP,
  ContactImportField,
  PersonType,
  type ContactImportRowDto,
} from '@pacams/shared';

import type {
  ContactExportWorkbookRow,
  ContactWorkbookCodec,
  ParsedContactImportRow,
} from './types';

interface SheetJsWorksheet {
  [cell: string]: unknown;
}

/** Hard cap on imported data rows; guards against zip-bomb workbooks. */
export const MAX_CONTACT_IMPORT_ROWS = 5_000;

/**
 * Data-row count implied by a worksheet '!ref' range (e.g. "A1:O5001"),
 * excluding the header row. Returns null when the ref is absent/unparsable.
 * Checking the declared range before sheet_to_json avoids materialising a
 * huge table just to reject it.
 */
export function declaredDataRows(ref: unknown): number | null {
  if (typeof ref !== 'string') return null;
  const match = /^[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec(ref.trim().toUpperCase());
  if (!match) return null;
  const firstRow = Number(match[1]);
  const lastRow = match[2] === undefined ? firstRow : Number(match[2]);
  return Math.max(0, lastRow - firstRow);
}

function tooManyRowsError(): Error {
  return Object.assign(
    new Error(`导入行数超过上限（最多 ${MAX_CONTACT_IMPORT_ROWS} 行），请拆分文件后重试`),
    { code: 'IMPORT_TOO_MANY_ROWS', statusCode: 400 },
  );
}

interface SheetJsWorkbook {
  SheetNames: string[];
  Sheets: Record<string, SheetJsWorksheet | undefined>;
}

interface SheetJsModule {
  read(input: Buffer, options: { cellDates: boolean; type: 'buffer' }): SheetJsWorkbook;
  write(
    workbook: SheetJsWorkbook,
    options: { bookType: 'xlsx'; type: 'buffer' },
  ): Buffer | Uint8Array;
  utils: {
    sheet_to_json<T>(sheet: SheetJsWorksheet, options: { defval: null; raw: boolean }): T[];
    json_to_sheet(
      rows: readonly ContactExportWorkbookRow[],
      options: { header: string[] },
    ): SheetJsWorksheet;
    book_new(): SheetJsWorkbook;
    book_append_sheet(workbook: SheetJsWorkbook, worksheet: SheetJsWorksheet, name: string): void;
  };
}

type RawWorkbookRow = Record<string, unknown>;

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim();
  return normalized || null;
}

function normalizeDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + Math.trunc(value) * 86_400_000).toISOString().slice(0, 10);
  }

  const normalized = String(value).trim();
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(normalized);

  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date.toISOString().slice(0, 10);
}

function normalizePersonType(
  value: unknown,
): typeof PersonType.Member | typeof PersonType.GospelFriend | null {
  const normalized = nullableString(value)?.toLowerCase();

  if (!normalized || ['member', '正式圣徒', '圣徒', '成员'].includes(normalized)) {
    return PersonType.Member;
  }

  if (['gospel_friend', '福音朋友'].includes(normalized)) {
    return PersonType.GospelFriend;
  }

  return null;
}

function normalizeGroupNames(value: unknown): string[] {
  const normalized = nullableString(value);
  if (!normalized) return [];

  return [
    ...new Set(
      normalized
        .split(/[,，、;；|]/)
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
}

function fieldValues(row: RawWorkbookRow): Partial<Record<ContactImportField, unknown>> {
  const values: Partial<Record<ContactImportField, unknown>> = {};

  for (const [header, field] of Object.entries(CONTACT_IMPORT_COLUMN_MAP)) {
    if (Object.hasOwn(row, header)) {
      values[field] = row[header];
    }
  }

  return values;
}

export function mapWorkbookRows(rows: readonly RawWorkbookRow[]): ParsedContactImportRow[] {
  return rows.map((row, index) => {
    const values = fieldValues(row);
    const validationErrors: string[] = [];
    const displayName = nullableString(values[ContactImportField.DisplayName]) ?? '';
    const personType = normalizePersonType(values[ContactImportField.PersonType]);
    const birthDate = normalizeDate(values[ContactImportField.BirthDate]);
    const baptismDate = normalizeDate(values[ContactImportField.BaptismDate]);
    const rawBirthDate = nullableString(values[ContactImportField.BirthDate]);
    const rawBaptismDate = nullableString(values[ContactImportField.BaptismDate]);
    const email = nullableString(values[ContactImportField.Email]);

    if (!displayName) validationErrors.push('姓名为必填项');
    if (!personType) validationErrors.push('联系人类型无效');
    if (rawBirthDate && !birthDate) validationErrors.push('出生日期格式无效');
    if (rawBaptismDate && !baptismDate) validationErrors.push('受浸日期格式无效');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      validationErrors.push('邮箱格式无效');
    }

    const data: ContactImportRowDto = {
      displayName,
      gender: nullableString(values[ContactImportField.Gender]),
      personType: personType ?? PersonType.Member,
      birthDate,
      phone: nullableString(values[ContactImportField.Phone]),
      phoneLabel: nullableString(values[ContactImportField.PhoneLabel]),
      email,
      address: nullableString(values[ContactImportField.Address]),
      addressDetail: nullableString(values[ContactImportField.AddressDetail]),
      groupNames: normalizeGroupNames(values[ContactImportField.GroupNames]),
      baptismDate,
      salvationSummary: nullableString(values[ContactImportField.SalvationSummary]),
      spiritualStatus: nullableString(values[ContactImportField.SpiritualStatus]),
      notes: nullableString(values[ContactImportField.Notes]),
    };

    return { rowNumber: index + 2, data, validationErrors };
  });
}

async function loadSheetJs(): Promise<SheetJsModule> {
  const moduleName = 'xlsx';
  return import(moduleName) as Promise<SheetJsModule>;
}

export class SheetJsContactWorkbookCodec implements ContactWorkbookCodec {
  async parse(input: Buffer): Promise<ParsedContactImportRow[]> {
    const sheetJs = await loadSheetJs();
    const workbook = sheetJs.read(input, { type: 'buffer', cellDates: true });
    const firstSheetName = workbook.SheetNames[0];
    const firstSheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;

    if (!firstSheet) {
      throw Object.assign(new Error('Workbook does not contain a worksheet'), {
        code: 'EMPTY_WORKBOOK',
        statusCode: 400,
      });
    }

    const declared = declaredDataRows(firstSheet['!ref']);
    if (declared !== null && declared > MAX_CONTACT_IMPORT_ROWS) {
      throw tooManyRowsError();
    }

    const rows = sheetJs.utils.sheet_to_json<RawWorkbookRow>(firstSheet, {
      defval: null,
      raw: true,
    });

    if (rows.length > MAX_CONTACT_IMPORT_ROWS) {
      throw tooManyRowsError();
    }

    return mapWorkbookRows(rows);
  }

  async writeExport(rows: readonly ContactExportWorkbookRow[]): Promise<Buffer> {
    const sheetJs = await loadSheetJs();
    const headers = Object.values(CONTACT_IMPORT_FIELD_HEADER_MAP);
    const worksheet = sheetJs.utils.json_to_sheet(rows, { header: headers });
    const workbook = sheetJs.utils.book_new();
    sheetJs.utils.book_append_sheet(workbook, worksheet, '联系人');
    const output = sheetJs.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    return Buffer.isBuffer(output) ? output : Buffer.from(output);
  }
}
