import fastifyJwt from '@fastify/jwt';
import { DuplicateDetectionRule, PersonType, Role, type ContactImportRowDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { contactsImportRouter } from '../../src/modules/imports/router';
import type {
  ContactImportService,
  ContactExportService,
  ContactWorkbookCodec,
  ParsedContactImportRow,
} from '../../src/modules/imports/types';
import { mapWorkbookRows } from '../../src/modules/imports/workbook';

const JWT_SECRET = 'imports-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const CONTACT_ID = '77777777-7777-4777-8777-777777777777';
const AUDIT_ID = '99999999-9999-4999-8999-999999999999';

const rowData: ContactImportRowDto = {
  displayName: '张三',
  gender: null,
  personType: PersonType.Member,
  birthDate: '1990-02-03',
  phone: '13812345678',
  phoneLabel: null,
  email: null,
  address: null,
  addressDetail: null,
  groupNames: [],
  baptismDate: null,
  salvationSummary: null,
  spiritualStatus: null,
  notes: null,
};
const parsedRows: ParsedContactImportRow[] = [
  { rowNumber: 2, data: rowData, validationErrors: [] },
];
const parse = vi.fn(async () => parsedRows);
const writeExport = vi.fn(async () => Buffer.from('xlsx-output'));
const preview = vi.fn(async () => ({
  duplicateDetectionRule: DuplicateDetectionRule.SameName,
  rows: [
    {
      ...parsedRows[0]!,
      isDuplicate: false,
      duplicateDetectionRule: DuplicateDetectionRule.SameName,
      duplicateMatches: [],
    },
  ],
}));
const confirm = vi.fn(async () => ({
  importedCount: 1,
  skippedCount: 0,
  contactIds: [CONTACT_ID],
}));
const exportContacts = vi.fn(async () => ({ rows: [{ 姓名: '张三' }], auditEventId: AUDIT_ID }));
const workbookCodec: ContactWorkbookCodec = { parse, writeExport };
const importService: ContactImportService = { preview, confirm };
const exportService: ContactExportService = { exportContacts };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(contactsImportRouter, {
  prefix: '/contacts',
  workbookCodec,
  importService,
  exportService,
});

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function token(role: Role, exportPermission = false): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [
      {
        role,
        scopeType: exportPermission ? 'contacts.export' : null,
        scopeId: null,
      },
    ],
    mustChangePassword: false,
  });
}

describe('contact workbook mapping', () => {
  it('maps Chinese headers, dates, groups, and gospel friend type', () => {
    const [row] = mapWorkbookRows([
      {
        姓名: '李四',
        联系人类型: '福音朋友',
        出生日期: '1988/6/5',
        分组: '福音朋友，南区',
      },
    ]);

    expect(row).toMatchObject({
      rowNumber: 2,
      validationErrors: [],
      data: {
        displayName: '李四',
        personType: PersonType.GospelFriend,
        birthDate: '1988-06-05',
        groupNames: ['福音朋友', '南区'],
      },
    });
  });

  it('reports invalid required and date fields', () => {
    const [row] = mapWorkbookRows([{ 姓名: '', 出生日期: 'not-a-date' }]);

    expect(row?.validationErrors).toEqual(['姓名为必填项', '出生日期格式无效']);
  });
});

describe('POST /contacts/import', () => {
  it('parses an xlsx body and returns a preview for administrators', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/contacts/import',
      headers: {
        authorization: `Bearer ${token(Role.Admin)}`,
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      payload: Buffer.from('workbook'),
    });

    expect(response.statusCode).toBe(200);
    expect(parse).toHaveBeenCalledWith(Buffer.from('workbook'));
    expect(preview).toHaveBeenCalledWith(parsedRows, DuplicateDetectionRule.SameName);
  });

  it('confirms selected rows and forwards the default group', async () => {
    const defaultGroupId = '88888888-8888-4888-8888-888888888888';
    const response = await app.inject({
      method: 'POST',
      url: '/contacts/import',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
      payload: {
        duplicateDetectionRule: DuplicateDetectionRule.SameName,
        defaultGroupId,
        rows: [{ rowNumber: 2, data: rowData, action: 'import' }],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        defaultGroupId,
        rows: [expect.objectContaining({ action: 'import' })],
      }),
    );
  });

  it.each([Role.GroupLeader, Role.Member])('rejects imports by %s', async (role) => {
    const response = await app.inject({
      method: 'POST',
      url: '/contacts/import',
      headers: { authorization: `Bearer ${token(role)}` },
      payload: {
        duplicateDetectionRule: DuplicateDetectionRule.SameName,
        rows: [],
      },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('GET /contacts/export', () => {
  it('exports an xlsx file for a super administrator and records the actor', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/contacts/export?q=zhang&type=member',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(response.rawPayload).toEqual(Buffer.from('xlsx-output'));
    expect(exportContacts).toHaveBeenLastCalledWith(USER_ID, '127.0.0.1', {
      q: 'zhang',
      type: PersonType.Member,
    });
    expect(writeExport).toHaveBeenLastCalledWith([{ 姓名: '张三' }]);
  });

  it('allows an administrator with the independent export grant', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/contacts/export',
      headers: { authorization: `Bearer ${token(Role.Admin, true)}` },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects an administrator without the independent export grant', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/contacts/export',
      headers: { authorization: `Bearer ${token(Role.Admin)}` },
    });

    expect(response.statusCode).toBe(403);
  });

  it.each([Role.GroupLeader, Role.Member])('rejects exports by %s', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/contacts/export',
      headers: { authorization: `Bearer ${token(role, true)}` },
    });

    expect(response.statusCode).toBe(403);
  });
});
