import {
  DuplicateDetectionRule,
  PersonType,
  Role,
  type ContactImportConfirmRowDto,
  type ContactExportRequestDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { getAccessTokenPayload, requireRole } from '../../guards';
import { LazyDatabaseContactExportService, LazyDatabaseContactImportService } from './service';
import type {
  ContactImportConfirmRequest,
  ContactImportService,
  ContactExportService,
  ContactWorkbookCodec,
} from './types';
import { SheetJsContactWorkbookCodec } from './workbook';

interface ContactsImportRouterOptions {
  exportService?: ContactExportService;
  importService?: ContactImportService;
  workbookCodec?: ContactWorkbookCodec;
}

interface ImportQuery {
  duplicateDetectionRule?: DuplicateDetectionRule;
}

interface ExportQuery {
  q?: string;
  group?: UUID;
  type?: (typeof PersonType)[keyof typeof PersonType];
  contactIds?: string | string[];
}

export const CONTACT_EXPORT_PERMISSION = 'contacts.export';

const IMPORT_BODY_LIMIT = 10 * 1024 * 1024;
const workbookContentTypes = [
  'application/octet-stream',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

const exportQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 160 },
    group: { type: 'string', format: 'uuid' },
    type: { type: 'string', enum: Object.values(PersonType) },
    contactIds: {
      anyOf: [
        { type: 'string' },
        { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 500 },
      ],
    },
  },
} as const;

function parseBuffer(
  _request: unknown,
  body: Buffer,
  done: (error: Error | null, value?: Buffer) => void,
): void {
  done(null, body);
}

function extractMultipartFile(body: Buffer, contentType: string): Buffer {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2]?.trim();

  if (!boundary) {
    throw Object.assign(new Error('Multipart boundary is missing'), {
      code: 'INVALID_MULTIPART_BODY',
      statusCode: 400,
    });
  }

  const delimiter = Buffer.from(`--${boundary}`);
  let cursor = body.indexOf(delimiter);

  while (cursor >= 0) {
    const headersStart = cursor + delimiter.length + 2;
    const headersEnd = body.indexOf(Buffer.from('\r\n\r\n'), headersStart);
    if (headersEnd < 0) break;

    const headers = body.subarray(headersStart, headersEnd).toString('utf8');
    const contentStart = headersEnd + 4;
    const nextBoundary = body.indexOf(delimiter, contentStart);
    if (nextBoundary < 0) break;

    if (/content-disposition:[^\r\n]*filename=/i.test(headers)) {
      return body.subarray(contentStart, Math.max(contentStart, nextBoundary - 2));
    }

    cursor = nextBoundary;
  }

  throw Object.assign(new Error('Multipart body does not contain a file'), {
    code: 'IMPORT_FILE_MISSING',
    statusCode: 400,
  });
}

function isConfirmRow(value: unknown): value is ContactImportConfirmRowDto {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<ContactImportConfirmRowDto>;
  return (
    Number.isInteger(row.rowNumber) &&
    (row.action === 'import' || row.action === 'skip') &&
    Boolean(row.data && typeof row.data === 'object')
  );
}

function requireConfirmRequest(value: unknown): ContactImportConfirmRequest {
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) {
    throw Object.assign(new Error('Import confirmation body is invalid'), {
      code: 'INVALID_IMPORT_CONFIRMATION',
      statusCode: 400,
    });
  }

  const body = value as Partial<ContactImportConfirmRequest>;
  if (
    !Object.values(DuplicateDetectionRule).includes(body.duplicateDetectionRule!) ||
    !Array.isArray(body.rows) ||
    !body.rows.every(isConfirmRow)
  ) {
    throw Object.assign(new Error('Import confirmation body is invalid'), {
      code: 'INVALID_IMPORT_CONFIRMATION',
      statusCode: 400,
    });
  }

  return body as ContactImportConfirmRequest;
}

async function requireContactExportPermission(
  request: Parameters<typeof getAccessTokenPayload>[0],
) {
  const user = await getAccessTokenPayload(request);

  if (user.roles.includes(Role.SuperAdmin)) return;

  const hasIndependentGrant = user.assignments.some(
    (assignment) =>
      assignment.role === Role.Admin && assignment.scopeType === CONTACT_EXPORT_PERMISSION,
  );

  if (!user.roles.includes(Role.Admin) || !hasIndependentGrant) {
    throw Object.assign(new Error('Contact export permission required'), {
      code: 'CONTACT_EXPORT_FORBIDDEN',
      statusCode: 403,
    });
  }
}

function normalizeExportQuery(query: ExportQuery): ContactExportRequestDto {
  const request: ContactExportRequestDto = {};

  if (query.q !== undefined) request.q = query.q;
  if (query.group !== undefined) request.group = query.group;
  if (query.type !== undefined) request.type = query.type;

  if (query.contactIds !== undefined) {
    const values = Array.isArray(query.contactIds) ? query.contactIds : query.contactIds.split(',');
    request.contactIds = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  }

  return request;
}

export const contactsImportRouter: FastifyPluginAsync<ContactsImportRouterOptions> = async (
  app,
  options,
) => {
  const ownedService = options.importService ? null : new LazyDatabaseContactImportService();
  const ownedExportService = options.exportService ? null : new LazyDatabaseContactExportService();
  const importService = options.importService ?? ownedService!;
  const exportService = options.exportService ?? ownedExportService!;
  const workbookCodec = options.workbookCodec ?? new SheetJsContactWorkbookCodec();

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }
  if (ownedExportService) {
    app.addHook('onClose', async () => ownedExportService.close());
  }

  for (const contentType of workbookContentTypes) {
    app.addContentTypeParser(
      contentType,
      { parseAs: 'buffer', bodyLimit: IMPORT_BODY_LIMIT },
      parseBuffer,
    );
  }
  app.addContentTypeParser(
    /^multipart\/form-data/i,
    { parseAs: 'buffer', bodyLimit: IMPORT_BODY_LIMIT },
    parseBuffer,
  );

  app.post<{ Body: Buffer | ContactImportConfirmRequest; Querystring: ImportQuery }>(
    '/import',
    {
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      if (Buffer.isBuffer(request.body)) {
        const contentType = request.headers['content-type'] ?? '';
        const workbook = contentType.toLowerCase().startsWith('multipart/form-data')
          ? extractMultipartFile(request.body, contentType)
          : request.body;
        const rows = await workbookCodec.parse(workbook);
        const duplicateDetectionRule =
          request.query.duplicateDetectionRule ?? DuplicateDetectionRule.SameName;

        return importService.preview(rows, duplicateDetectionRule);
      }

      return importService.confirm(requireConfirmRequest(request.body));
    },
  );

  app.get<{ Querystring: ExportQuery }>(
    '/export',
    {
      schema: { querystring: exportQuerySchema },
      preHandler: [requireRole(Role.SuperAdmin, Role.Admin), requireContactExportPermission],
    },
    async (request, reply) => {
      const result = await exportService.exportContacts(
        request.user.sub,
        request.ip,
        normalizeExportQuery(request.query),
      );
      const workbook = await workbookCodec.writeExport(result.rows);
      const date = new Date().toISOString().slice(0, 10);

      return reply
        .header('Cache-Control', 'no-store')
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', `attachment; filename="contacts-${date}.xlsx"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(workbook);
    },
  );
};
