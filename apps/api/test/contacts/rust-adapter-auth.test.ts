import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';

import { Role } from '@pacams/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../src/app';
import { type RustContactsDependencies } from '../../src/modules/contacts/rust-adapter';
import type { RustContactsConfig } from '../../src/modules/contacts/rust-adapter-config';
import { LazyDatabaseContactsService } from '../../src/modules/contacts/service';
import type { ContactsService } from '../../src/modules/contacts/types';
import type { AccessTokenPayload, IdentityService } from '../../src/modules/identity/types';

const USER = '20000000-0000-4000-8000-000000000001';
const PERSON = '20000000-0000-4000-8000-000000000002';
const GROUP = '20000000-0000-4000-8000-000000000003';
const config: RustContactsConfig = {
  mode: 'rust',
  socketPath: '/synthetic-private/contacts.sock',
  expectedUid: 1234,
  timeoutMs: 100,
  maxResponseBytes: 2048,
};
const empty = { items: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
const claims: AccessTokenPayload = {
  sub: USER,
  personId: PERSON,
  tokenType: 'access',
  roles: [Role.GroupLeader],
  assignments: [{ role: Role.GroupLeader, scopeType: 'group', scopeId: GROUP }],
  mustChangePassword: false,
};
const unexpected = async (): Promise<never> => {
  throw new Error('Unexpected identity/delegate invocation');
};
const identityService: IdentityService = {
  login: unexpected,
  changePassword: unexpected,
  getPrincipalById: unexpected,
  beginMfaSetup: unexpected,
  confirmMfaSetup: unexpected,
  verifyMfaLogin: unexpected,
  disableMfa: unexpected,
};
const appOptions = {
  identityService,
  jwtSecret: randomBytes(32).toString('hex'),
  jwtRefreshSecret: randomBytes(32).toString('hex'),
};
function delegate() {
  return {
    list: vi.fn<ContactsService['list']>().mockResolvedValue(empty),
    create: unexpected,
    get: unexpected,
    update: unexpected,
    archive: unexpected,
    reveal: unexpected,
    close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}

// Real buildApp/router/JWT/validation/error pipeline with fake HTTP primitive and metadata.
// No login, database, listener, host socket, peer credential or process identity is exercised.
const payloads: unknown[] = [];
let statusCode = 200;
let responseBody: string = JSON.stringify(empty);
let connectionError = false;
const primitive = vi.fn<NonNullable<RustContactsDependencies['request']>>((_options, receive) => {
  const response = Object.assign(new EventEmitter(), {
    statusCode,
    headers: { 'content-type': 'application/json' },
    complete: false,
    destroy: vi.fn(),
  });
  const request = Object.assign(new EventEmitter(), {
    destroy: vi.fn(),
    end(body: string) {
      payloads.push(JSON.parse(body));
      queueMicrotask(() => {
        if (connectionError) {
          request.emit('error', new Error('private socket/SQL diagnostic'));
          return;
        }
        receive(response as unknown as IncomingMessage);
        response.emit('data', Buffer.from(responseBody));
        response.complete = true;
        response.emit('end');
        response.emit('close');
      });
    },
  });
  return request as unknown as ClientRequest;
});
const readMetadata = vi.fn<NonNullable<RustContactsDependencies['readMetadata']>>(async (path) => ({
  uid: 1234,
  mode: path === config.socketPath ? 0o600 : 0o700,
  isDirectory: () => path !== config.socketPath,
  isSocket: () => path === config.socketPath,
}));
const nodeDelegate = delegate();
const rustDelegate = delegate();
const node = buildApp({
  ...appOptions,
  contactsService: nodeDelegate,
  contactsRustDependencies: { request: primitive, readMetadata },
});
const rust = buildApp({
  ...appOptions,
  contactsService: rustDelegate,
  contactsBackend: config,
  contactsRustDependencies: { request: primitive, readMetadata },
});

beforeAll(async () => {
  await node.ready();
  await rust.ready();
});
afterAll(async () => {
  await node.close();
  await rust.close();
});
beforeEach(() => {
  payloads.length = 0;
  statusCode = 200;
  responseBody = JSON.stringify(empty);
  connectionError = false;
});

describe('QT-1 real Fastify auth and query pipeline', () => {
  it.each([
    { name: 'missing authentication', token: null, query: '', status: 401 },
    {
      name: 'wrong token kind refresh',
      token: { tokenType: 'refresh' as const },
      query: '',
      status: 401,
    },
    { name: 'wrong token kind mfa', token: { tokenType: 'mfa' as const }, query: '', status: 401 },
    { name: 'forced password change', token: { mustChangePassword: true }, query: '', status: 403 },
    { name: 'roleless', token: { roles: [], assignments: [] }, query: '', status: 403 },
    { name: 'malformed page', token: {}, query: '?page=0', status: 400 },
    { name: 'oversized page size', token: {}, query: '?pageSize=101', status: 400 },
    { name: 'invalid group UUID', token: {}, query: '?group=not-a-uuid', status: 400 },
    { name: 'invalid person type', token: {}, query: '?type=unknown', status: 400 },
    { name: 'overlong search', token: {}, query: '?q=' + 'x'.repeat(161), status: 400 },
  ])(
    '$name retains the original error and never touches transport',
    async ({ token, query, status }) => {
      const headers =
        token === null ? {} : { authorization: `Bearer ${node.jwt.sign({ ...claims, ...token })}` };
      const baseline = await node.inject({ method: 'GET', url: '/contacts' + query, headers });
      const adapted = await rust.inject({ method: 'GET', url: '/contacts' + query, headers });
      expect(baseline.statusCode).toBe(status);
      expect(adapted.statusCode).toBe(status);
      expect(adapted.json()).toEqual(baseline.json());
      expect(nodeDelegate.list).not.toHaveBeenCalled();
      expect(rustDelegate.list).not.toHaveBeenCalled();
      expect(primitive).not.toHaveBeenCalled();
      expect(readMetadata).not.toHaveBeenCalled();
      expect(payloads).toEqual([]);
    },
  );

  it('uses only authenticated actor and validated query despite forged headers and extra query fields', async () => {
    const result = await rust.inject({
      method: 'GET',
      url: `/contacts?q=synthetic&group=${GROUP}&type=member&page=1&pageSize=20&actor=forged&roles=super_admin&personId=forged&userId=forged&assignments=forged&backend=node&socketPath=forged&expectedUid=0`,
      headers: {
        authorization: `Bearer ${rust.jwt.sign(claims)}`,
        'x-actor': 'forged',
        'x-user-id': 'forged',
        'x-person-id': 'forged',
        'x-roles': 'super_admin',
        'x-contacts-backend': 'node',
        'x-socket-path': 'forged',
        'x-expected-uid': '0',
      },
    });
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.json()).toEqual(empty);
    expect(payloads).toEqual([
      {
        actor: {
          userId: USER,
          personId: PERSON,
          roles: claims.roles,
          assignments: claims.assignments,
        },
        query: { q: 'synthetic', group: GROUP, type: 'member', page: 1, pageSize: 20 },
      },
    ]);
    expect(primitive).toHaveBeenCalledTimes(1);
    expect(primitive.mock.calls[0]![0]).toMatchObject({
      socketPath: config.socketPath,
      path: '/internal/contacts/list',
    });
    expect(rustDelegate.list).not.toHaveBeenCalled();
  });

  it('keeps concurrent authenticated contexts in separate single requests', async () => {
    const second = {
      ...claims,
      sub: GROUP,
      personId: GROUP,
      roles: [Role.Member],
      assignments: [],
    };
    const results = await Promise.all(
      [claims, second].map((user) =>
        rust.inject({
          method: 'GET',
          url: '/contacts',
          headers: { authorization: `Bearer ${rust.jwt.sign(user)}` },
        }),
      ),
    );
    expect(results.map((result) => result.statusCode)).toEqual([200, 200]);
    expect(payloads).toEqual(
      expect.arrayContaining(
        [claims, second].map((user) => ({
          actor: {
            userId: user.sub,
            personId: user.personId,
            roles: user.roles,
            assignments: user.assignments,
          },
          query: { page: 1, pageSize: 20 },
        })),
      ),
    );
    expect(payloads).toHaveLength(2);
    expect(primitive).toHaveBeenCalledTimes(2);
    expect(rustDelegate.list).not.toHaveBeenCalled();
  });

  it('keeps the default node behavior even if HTTP callers request Rust', async () => {
    const result = await node.inject({
      method: 'GET',
      url: '/contacts?backend=rust&socketPath=forged&expectedUid=0',
      headers: { authorization: `Bearer ${node.jwt.sign(claims)}`, 'x-contacts-backend': 'rust' },
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual(empty);
    expect(nodeDelegate.list).toHaveBeenCalledTimes(1);
    expect(primitive).not.toHaveBeenCalled();
    expect(readMetadata).not.toHaveBeenCalled();
  });
});

describe('QT-2 backend failures through the unchanged API error handler', () => {
  it.each([
    'remote403',
    'database500',
    'malformed',
    'oversize',
    'invalid shape',
    'connection permission',
  ])('%s cannot become success through retry/fallback', async (failure) => {
    if (failure === 'remote403') {
      statusCode = 403;
      responseBody = 'private denial';
    }
    if (failure === 'database500') {
      statusCode = 500;
      responseBody = 'private SQL diagnostic';
    }
    if (failure === 'malformed') responseBody = '{"private":';
    if (failure === 'oversize') responseBody = 'private'.repeat(400);
    if (failure === 'invalid shape')
      responseBody = JSON.stringify({ ...empty, privateProfile: 'private' });
    if (failure === 'connection permission') connectionError = true;
    const result = await rust.inject({
      method: 'GET',
      url: '/contacts',
      headers: { authorization: `Bearer ${rust.jwt.sign(claims)}` },
    });
    const expectedStatus = failure === 'remote403' ? 403 : 502;
    expect(result.statusCode).toBe(expectedStatus);
    expect(result.json()).toEqual({
      statusCode: expectedStatus,
      code: failure === 'remote403' ? 'CONTACTS_BACKEND_FORBIDDEN' : 'CONTACTS_BACKEND_UNAVAILABLE',
      error: failure === 'remote403' ? 'Forbidden' : 'Bad Gateway',
      message:
        failure === 'remote403'
          ? 'Contacts list backend denied request'
          : 'Contacts list backend unavailable',
    });
    expect(result.body).not.toContain('private');
    expect(primitive).toHaveBeenCalledTimes(1);
    expect(rustDelegate.list).not.toHaveBeenCalled();
    expect(payloads).toHaveLength(1);
  });
});

describe('application selection and close lifecycle', () => {
  it.each(['node', 'rust'] as const)('closes the injected %s delegate once', async (mode) => {
    const service = delegate();
    const app = buildApp({
      ...appOptions,
      contactsService: service,
      contactsBackend: mode === 'rust' ? config : { mode },
      contactsRustDependencies: { request: primitive, readMetadata },
    });
    await app.ready();
    await Promise.all([app.close(), app.close()]);
    await app.close();
    expect(service.close).toHaveBeenCalledTimes(1);
    expect(primitive).not.toHaveBeenCalled();
    expect(readMetadata).not.toHaveBeenCalled();
  });
  it.each(['node', 'rust'] as const)(
    'closes the app/router-created lazy delegate once in %s mode',
    async (mode) => {
      const close = vi.spyOn(LazyDatabaseContactsService.prototype, 'close');
      try {
        const app = buildApp({
          ...appOptions,
          contactsBackend: mode === 'rust' ? config : { mode },
          contactsRustDependencies: { request: primitive, readMetadata },
        });
        expect((await app.inject({ method: 'GET', url: '/contacts' })).statusCode).toBe(401);
        await app.close();
        expect(close).toHaveBeenCalledTimes(1);
        expect(primitive).not.toHaveBeenCalled();
        expect(readMetadata).not.toHaveBeenCalled();
      } finally {
        close.mockRestore();
      }
    },
  );
  it('rejects incomplete enabled configuration before creating resources', () => {
    expect(() =>
      buildApp({ ...appOptions, contactsBackend: { mode: 'rust' } as RustContactsConfig }),
    ).toThrow('Invalid contacts list backend configuration');
    expect(primitive).not.toHaveBeenCalled();
    expect(readMetadata).not.toHaveBeenCalled();
  });
});
