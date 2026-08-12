import { Readable } from 'node:stream';

import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { backupRouter } from '../../src/modules/backup/router';
import { BackupUnavailableError, type BackupService } from '../../src/modules/backup/types';

const JWT_SECRET = 'backup-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';

const createDump = vi.fn(async () => ({
  filename: 'pacams-backup-20260811-120000.sql.gz',
  stream: Readable.from([Buffer.from('dump-bytes')]),
}));
const status = vi.fn(async () => ({
  archiveDirAvailable: true,
  archives: [
    {
      kind: 'daily' as const,
      modifiedAt: '2026-08-11T03:00:00.000Z',
      name: 'pacams-20260811-030000.sql.gz.enc',
      sizeBytes: 10112,
    },
  ],
}));
const backupService: BackupService = { createDump, status };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(backupRouter, { prefix: '/backup', backupService });

beforeAll(async () => app.ready());
beforeEach(() => {
  createDump.mockClear();
  status.mockClear();
});
afterAll(async () => app.close());

function token(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('backup permission matrix', () => {
  it.each([
    [Role.SuperAdmin, 200],
    [Role.Admin, 403],
    [Role.GroupLeader, 403],
    [Role.Member, 403],
  ] as const)('GET /backup/status as %s -> %i', async (role, expected) => {
    const response = await app.inject({
      method: 'GET',
      url: '/backup/status',
      headers: { authorization: `Bearer ${token(role)}` },
    });
    expect(response.statusCode).toBe(expected);
  });

  it('rejects anonymous download', async () => {
    const response = await app.inject({ method: 'GET', url: '/backup/download' });
    expect(response.statusCode).toBe(401);
    expect(createDump).not.toHaveBeenCalled();
  });
});

describe('backup download', () => {
  it('streams a gzip attachment for the super admin', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/backup/download',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/gzip');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="pacams-backup-20260811-120000.sql.gz"',
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toBe('dump-bytes');
  });

  it('returns 503 when pg_dump is unavailable', async () => {
    createDump.mockRejectedValueOnce(new BackupUnavailableError('pg_dump is not installed'));

    const response = await app.inject({
      method: 'GET',
      url: '/backup/download',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json().message).toContain('pg_dump');
  });
});

describe('backup status', () => {
  it('returns scheduled archives for the super admin', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/backup/status',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      archiveDirAvailable: true,
      archives: [
        {
          kind: 'daily',
          modifiedAt: '2026-08-11T03:00:00.000Z',
          name: 'pacams-20260811-030000.sql.gz.enc',
          sizeBytes: 10112,
        },
      ],
    });
  });
});
