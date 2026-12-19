import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';

import { PersonType, Role, type ContactDetailDto } from '@pacams/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { maskPhone } from '../../src/guards';
import {
  CONTACTS_LIST_INTERNAL_PATH,
  RustContactsListAdapter,
  selectContactsService,
  type RustContactsDependencies,
  type SocketMetadata,
} from '../../src/modules/contacts/rust-adapter';
import {
  contactsBackendFromEnv,
  validateContactsBackendConfig,
  type ContactsBackendConfig,
  type RustContactsConfig,
} from '../../src/modules/contacts/rust-adapter-config';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const ID = '10000000-0000-4000-8000-000000000001';
const GROUP = '10000000-0000-4000-8000-000000000002';
const actor: ContactActor = { userId: ID, personId: ID, roles: [Role.Member], assignments: [] };
const config: RustContactsConfig = {
  mode: 'rust',
  socketPath: '/synthetic-private/contacts.sock',
  expectedUid: 1234,
  timeoutMs: 50,
  maxResponseBytes: 4096,
};
const empty = { items: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
const detail: ContactDetailDto = {
  id: ID,
  displayName: 'Synthetic contact',
  personType: PersonType.Member,
  primaryPhone: null,
  groupIds: [],
  gender: null,
  status: 'active',
  rowVersion: 1,
  phones: [],
  groups: [],
  privateProfile: null,
  pastoralProfile: null,
};
function delegate() {
  return {
    list: vi
      .fn<ContactsService['list']>()
      .mockRejectedValue(new Error('Node list fallback forbidden')),
    create: vi.fn<ContactsService['create']>().mockResolvedValue(detail),
    get: vi.fn<ContactsService['get']>().mockResolvedValue(detail),
    update: vi.fn<ContactsService['update']>().mockResolvedValue(detail),
    archive: vi.fn<ContactsService['archive']>().mockResolvedValue(undefined),
    reveal: vi.fn<ContactsService['reveal']>().mockResolvedValue({
      field: 'phone',
      value: null,
      audit: {
        auditEventId: ID,
        contactId: ID,
        field: 'phone',
        recordedAt: '2026-01-01T00:00:00Z',
      },
    }),
    close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}
function metadata(socket: boolean, changes: Partial<SocketMetadata> = {}): SocketMetadata {
  return {
    uid: config.expectedUid,
    mode: socket ? 0o600 : 0o700,
    isSocket: () => socket,
    isDirectory: () => !socket,
    ...changes,
  };
}

// Controlled node:http primitive and lstat metadata, not a real socket, peer or database.
function fixture(overrides: Partial<RustContactsConfig> = {}) {
  const service = delegate();
  const response = Object.assign(new EventEmitter(), {
    statusCode: 200,
    headers: { 'content-type': 'application/json' } as Record<string, string>,
    complete: false,
    destroy: vi.fn(),
  });
  const send = (body: Buffer | string = JSON.stringify(empty)) => {
    response.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(body));
    response.complete = true;
    response.emit('end');
    response.emit('close');
  };
  let receive: (response: IncomingMessage) => void;
  let respond = () => {
    receive(response as unknown as IncomingMessage);
    send();
  };
  const request = Object.assign(new EventEmitter(), {
    end: vi.fn((_body: string) => {
      queueMicrotask(() => respond());
    }),
    destroy: vi.fn(),
  });
  const primitive = vi.fn<NonNullable<RustContactsDependencies['request']>>(
    (_options, callback) => {
      receive = callback;
      return request as unknown as ClientRequest;
    },
  );
  const readMetadata = vi.fn<NonNullable<RustContactsDependencies['readMetadata']>>(async (path) =>
    metadata(path === config.socketPath),
  );
  const adapter = new RustContactsListAdapter(
    service,
    { ...config, ...overrides },
    { request: primitive, readMetadata },
  );
  return {
    adapter,
    service,
    response,
    request,
    primitive,
    readMetadata,
    send,
    setResponse(action: () => void) {
      respond = action;
    },
    receive() {
      receive(response as unknown as IncomingMessage);
    },
    payload() {
      return JSON.parse(request.end.mock.calls[0]![0]) as { actor: ContactActor; query: object };
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('trusted default-off configuration', () => {
  it('returns the original service without constructing an adapter or reading transport dependencies', async () => {
    const service = delegate();
    service.list.mockResolvedValue(empty);
    const touch = vi.fn(() => {
      throw new Error('disabled Rust dependency touched');
    });
    const dependencies = Object.defineProperties(
      {},
      { request: { get: touch }, readMetadata: { get: touch } },
    );
    const selected = selectContactsService(
      service,
      contactsBackendFromEnv({ CONTACTS_RUST_SOCKET_PATH: 'ignored' }),
      dependencies,
    );
    expect(selected).toBe(service);
    expect(selected).not.toBeInstanceOf(RustContactsListAdapter);
    expect(await selected.list(actor, {})).toEqual(empty);
    expect(service.list).toHaveBeenCalledExactlyOnceWith(actor, {});
    expect(touch).not.toHaveBeenCalled();
  });

  const env = {
    CONTACTS_LIST_BACKEND: 'rust',
    CONTACTS_RUST_SOCKET_PATH: config.socketPath,
    CONTACTS_RUST_EXPECTED_UID: '1234',
    CONTACTS_RUST_TIMEOUT_MS: '50',
    CONTACTS_RUST_MAX_RESPONSE_BYTES: '4096',
  };
  it('requires explicit complete enabled configuration', () => {
    expect(contactsBackendFromEnv({})).toEqual({ mode: 'node' });
    expect(contactsBackendFromEnv(env)).toEqual(config);
  });
  it.each(Object.keys(env))('rejects missing/invalid enabled setting %s', (key) => {
    expect(() => contactsBackendFromEnv({ ...env, [key]: '' })).toThrow(
      'Invalid contacts list backend configuration',
    );
  });
  it.each([
    { mode: 'typo' },
    { socketPath: 'relative.sock' },
    { socketPath: '/contacts.sock' },
    { socketPath: '/private/../contacts.sock' },
    { socketPath: '/private/socket\0' },
    { socketPath: '/private/' },
    { socketPath: '/private/' + 'x'.repeat(104) },
    { expectedUid: -1 },
    { expectedUid: 1.5 },
    { expectedUid: 4_294_967_295 },
    { timeoutMs: 0 },
    { timeoutMs: 60_001 },
    { maxResponseBytes: 0 },
    { maxResponseBytes: 8_388_609 },
  ])('rejects invalid configuration %j', (changes) => {
    expect(() =>
      validateContactsBackendConfig({ ...config, ...changes } as ContactsBackendConfig),
    ).toThrow('Invalid contacts list backend configuration');
  });
});

describe('single bounded contacts list exchange', () => {
  it('sends only actor and list query to the dedicated private path', async () => {
    const f = fixture();
    expect(
      await f.adapter.list(actor, { q: ' %_\\ ', group: GROUP, type: PersonType.Member }),
    ).toEqual(empty);
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.primitive.mock.calls[0]![0]).toEqual({
      socketPath: config.socketPath,
      path: CONTACTS_LIST_INTERNAL_PATH,
      method: 'POST',
      agent: false,
      maxHeaderSize: 8192,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        connection: 'close',
        'content-length': Buffer.byteLength(f.request.end.mock.calls[0]![0]),
      },
    });
    expect(f.payload()).toEqual({
      actor,
      query: { q: ' %_\\ ', group: GROUP, type: 'member', page: 1, pageSize: 20 },
    });
    expect(f.readMetadata.mock.calls).toEqual([['/synthetic-private'], [config.socketPath]]);
    expect(f.service.list).not.toHaveBeenCalled();
  });

  it.each(['ECONNREFUSED', 'EACCES', 'ENOENT', 'ECONNRESET'])(
    'fails once for %s without fallback or leaking details',
    async (code) => {
      const f = fixture();
      f.setResponse(() =>
        f.request.emit(
          'error',
          Object.assign(new Error('private socket and SQL details'), { code }),
        ),
      );
      await expect(f.adapter.list(actor, {})).rejects.toMatchObject({
        statusCode: 502,
        message: 'Contacts list backend unavailable',
      });
      expect(f.primitive).toHaveBeenCalledTimes(1);
      expect(f.request.destroy).toHaveBeenCalledTimes(1);
      expect(f.service.list).not.toHaveBeenCalled();
    },
  );

  it.each([403, 500, 401, 302, 204])(
    'rejects remote status %s (403 denial, 500 database denial) once',
    async (status) => {
      const f = fixture();
      f.response.statusCode = status;
      f.setResponse(() => {
        f.receive();
        f.send('private database error details');
      });
      await expect(f.adapter.list(actor, {})).rejects.toMatchObject({
        statusCode: status === 403 ? 403 : 502,
      });
      expect(f.primitive).toHaveBeenCalledTimes(1);
      expect(f.response.destroy).toHaveBeenCalledTimes(1);
      expect(f.service.list).not.toHaveBeenCalled();
    },
  );

  it.each(['construct', 'write'])('sanitizes synchronous %s failures', async (point) => {
    const f = fixture();
    if (point === 'construct')
      f.primitive.mockImplementationOnce(() => {
        throw new Error('private');
      });
    else
      f.request.end.mockImplementationOnce(() => {
        throw new Error('private');
      });
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({
      statusCode: 502,
      message: 'Contacts list backend unavailable',
    });
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.service.list).not.toHaveBeenCalled();
  });

  it.each(['no headers', 'trickle'])('enforces the total deadline during %s', async (caseName) => {
    vi.useFakeTimers();
    const f = fixture({ timeoutMs: 20 });
    f.setResponse(() => {
      if (caseName === 'trickle') {
        f.receive();
        f.response.emit('data', Buffer.from('{'));
      }
    });
    const pending = f.adapter.list(actor, {});
    const rejected = expect(pending).rejects.toMatchObject({ statusCode: 504 });
    await vi.advanceTimersByTimeAsync(19);
    expect(f.request.destroy).not.toHaveBeenCalled();
    f.response.emit('data', Buffer.from(' '));
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.request.destroy).toHaveBeenCalledTimes(1);
    expect(f.service.list).not.toHaveBeenCalled();
  });

  it('bounds hanging metadata and never starts a late request', async () => {
    vi.useFakeTimers();
    const f = fixture();
    let release!: (value: SocketMetadata) => void;
    f.readMetadata.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 504 });
    await vi.advanceTimersByTimeAsync(50);
    await pending;
    release(metadata(false));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.readMetadata).toHaveBeenCalledTimes(1);
    expect(f.primitive).not.toHaveBeenCalled();
    expect(f.service.list).not.toHaveBeenCalled();
  });

  it.each(['aborted', 'close', 'error', 'incomplete end', 'bad JSON', 'bad UTF8', 'wrong length'])(
    'rejects %s once',
    async (failure) => {
      const f = fixture();
      if (failure === 'wrong length') f.response.headers['content-length'] = '999';
      f.setResponse(() => {
        f.receive();
        if (failure === 'bad JSON') f.send('{"items":');
        else if (failure === 'bad UTF8') f.send(Buffer.from([0xc3, 0x28]));
        else if (failure === 'wrong length') f.send();
        else if (failure === 'incomplete end') f.response.emit('end');
        else f.response.emit(failure, new Error('private'));
      });
      await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
      expect(f.primitive).toHaveBeenCalledTimes(1);
      expect(f.service.list).not.toHaveBeenCalled();
    },
  );

  it.each([
    { 'content-length': '4097' },
    { 'content-length': '-1' },
    { 'content-length': 'wat' },
    { 'content-type': 'text/html' },
    { 'content-encoding': 'gzip' },
  ])('rejects unsupported or oversized response headers %j', async (headers) => {
    const f = fixture();
    Object.assign(f.response.headers, headers);
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.service.list).not.toHaveBeenCalled();
  });

  it('accepts the exact byte cap and rejects multibyte chunks one byte over it', async () => {
    const body = JSON.stringify({
      items: [
        { id: ID, displayName: '测试', personType: 'member', groupIds: [], maskedPhone: null },
      ],
      pagination: { ...empty.pagination, total: 1, totalPages: 1 },
    });
    for (const excess of [0, 1]) {
      const f = fixture({ maxResponseBytes: Buffer.byteLength(body) - excess });
      f.setResponse(() => {
        f.receive();
        const buffer = Buffer.from(body);
        f.response.emit('data', buffer.subarray(0, 35));
        f.send(buffer.subarray(35));
      });
      if (excess)
        await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
      else expect(await f.adapter.list(actor, {})).toEqual(JSON.parse(body));
      expect(f.primitive).toHaveBeenCalledTimes(1);
      expect(f.service.list).not.toHaveBeenCalled();
    }
  });
});

describe('metadata preflight (synthetic; no peer identity proof)', () => {
  it.each([
    ['parent owner', false, { uid: 9999 }],
    ['parent group write', false, { mode: 0o720 }],
    ['parent world write', false, { mode: 0o702 }],
    ['parent public read', false, { mode: 0o744 }],
    ['parent symlink/file', false, { isDirectory: () => false }],
    ['socket owner', true, { uid: 9999 }],
    ['socket type/symlink', true, { isSocket: () => false }],
    ['socket group access', true, { mode: 0o660 }],
    ['socket world access', true, { mode: 0o602 }],
  ] as const)('rejects %s before transport', async (_label, socket, changes) => {
    const f = fixture();
    f.readMetadata.mockImplementation(async (path) => {
      const isSocket = path === config.socketPath;
      return metadata(isSocket, isSocket === socket ? changes : {});
    });
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
    expect(f.primitive).not.toHaveBeenCalled();
    expect(f.readMetadata).toHaveBeenCalledTimes(socket ? 2 : 1);
    expect(f.service.list).not.toHaveBeenCalled();
  });
  it('sanitizes a metadata permission error without retry', async () => {
    const f = fixture();
    f.readMetadata.mockRejectedValue(Object.assign(new Error('private path'), { code: 'EACCES' }));
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({
      statusCode: 502,
      message: 'Contacts list backend unavailable',
    });
    expect(f.readMetadata).toHaveBeenCalledTimes(1);
    expect(f.primitive).not.toHaveBeenCalled();
    expect(f.service.list).not.toHaveBeenCalled();
  });
});

describe('validated list and role-dependent fields', () => {
  const item = {
    id: ID,
    displayName: 'Synthetic',
    personType: 'member',
    groupIds: [GROUP],
    maskedPhone: null,
  };
  const roster = { items: [item], pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } };
  it.each(Object.values(Role))(
    'preserves exact fields and phone/null/UTF-16 behavior for %s',
    async (role) => {
      for (const phone of [null, '', ' ', '123', '123456', '+0012345678', '🙂🙂🙂🙂']) {
        const f = fixture();
        const { maskedPhone: _masked, ...common } = item;
        const actualItem =
          role === Role.Member
            ? { ...common, maskedPhone: phone ? maskPhone(phone) : null }
            : { ...common, primaryPhone: phone };
        const expected = { ...roster, items: [actualItem] };
        f.setResponse(() => {
          f.receive();
          f.send(JSON.stringify(expected));
        });
        expect(await f.adapter.list({ ...actor, roles: [role] }, {})).toEqual(expected);
        expect(f.primitive).toHaveBeenCalledTimes(1);
        expect(f.service.list).not.toHaveBeenCalled();
      }
    },
  );
  it.each([
    null,
    {},
    { ...roster, extra: 'private' },
    { ...roster, pagination: { ...roster.pagination, total: -1 } },
    { ...roster, pagination: { ...roster.pagination, page: 2 } },
    { ...roster, pagination: { ...roster.pagination, pageSize: 21 } },
    { ...roster, pagination: { ...roster.pagination, totalPages: 0 } },
    { ...roster, pagination: { ...roster.pagination, total: 1.5 } },
    { ...roster, pagination: { ...roster.pagination, total: Number.MAX_SAFE_INTEGER + 1 } },
    { ...roster, pagination: { ...roster.pagination, total: 0, totalPages: 0 } },
    { ...roster, items: Array.from({ length: 21 }, () => item) },
    ...[
      { ...item, primaryPhone: 'private' },
      { ...item, privateProfile: {} },
      { ...item, maskedPhone: '12345678' },
      { ...item, maskedPhone: 'raw****too-many-characters' },
      { ...item, maskedPhone: 123 },
      { ...item, id: 'bad' },
      { ...item, id: GROUP },
      { ...item, displayName: null },
      { ...item, groupIds: ['bad'] },
      { ...item, personType: 'unknown' },
      { id: ID, displayName: 'Synthetic', personType: 'member', groupIds: [] },
    ].map((badItem) => ({ ...roster, items: [badItem] })),
  ])(
    'rejects malformed or leaking roster %# once, never returning fallback data',
    async (payload) => {
      const f = fixture();
      f.setResponse(() => {
        f.receive();
        f.send(JSON.stringify(payload));
      });
      await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
      expect(f.primitive).toHaveBeenCalledTimes(1);
      expect(f.service.list).not.toHaveBeenCalled();
    },
  );
  it('rejects duplicate identities even if total and page size permit them', async () => {
    const f = fixture();
    f.setResponse(() => {
      f.receive();
      f.send(
        JSON.stringify({ items: [item, item], pagination: { ...roster.pagination, total: 2 } }),
      );
    });
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 502 });
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.service.list).not.toHaveBeenCalled();
  });
  it('requires the privileged phone field and preserves admin precedence', async () => {
    const f = fixture();
    f.setResponse(() => {
      f.receive();
      f.send(JSON.stringify(roster));
    });
    await expect(
      f.adapter.list({ ...actor, roles: [Role.Member, Role.Admin] }, {}),
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(f.service.list).not.toHaveBeenCalled();
  });
});

describe('delegation and shutdown ownership', () => {
  it('delegates all five non-list methods with their original arguments/results', async () => {
    const f = fixture();
    const create = { displayName: 'Synthetic' };
    const update = { row_version: 1 };
    const reveal = { field: 'phone' as const };
    expect(await f.adapter.create(actor, create)).toBe(detail);
    expect(await f.adapter.get(actor, ID)).toBe(detail);
    expect(await f.adapter.update(actor, ID, update)).toBe(detail);
    expect(await f.adapter.archive(actor, ID)).toBeUndefined();
    expect(await f.adapter.reveal(actor, ID, reveal, 'synthetic-ip')).toEqual(
      await f.service.reveal.mock.results[0]!.value,
    );
    expect(f.service.create).toHaveBeenCalledExactlyOnceWith(actor, create);
    expect(f.service.get).toHaveBeenCalledExactlyOnceWith(actor, ID);
    expect(f.service.update).toHaveBeenCalledExactlyOnceWith(actor, ID, update);
    expect(f.service.archive).toHaveBeenCalledExactlyOnceWith(actor, ID);
    expect(f.service.reveal).toHaveBeenCalledExactlyOnceWith(actor, ID, reveal, 'synthetic-ip');
    expect(f.primitive).not.toHaveBeenCalled();
    expect(f.readMetadata).not.toHaveBeenCalled();
  });
  it('propagates delegate errors without transport', async () => {
    const f = fixture();
    const error = new Error('delegate failure');
    f.service.get.mockRejectedValue(error);
    await expect(f.adapter.get(actor, ID)).rejects.toBe(error);
    expect(f.primitive).not.toHaveBeenCalled();
  });
  it('cancels outstanding requests and closes the delegate exactly once, including repeated/concurrent close', async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.setResponse(() => {});
    const pending = expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 503 });
    await vi.advanceTimersByTimeAsync(0);
    const closed = f.adapter.close();
    expect(f.adapter.close()).toBe(closed);
    await closed;
    await pending;
    await f.adapter.close();
    await expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 503 });
    expect(f.request.destroy).toHaveBeenCalledTimes(1);
    expect(f.service.close).toHaveBeenCalledTimes(1);
    expect(f.primitive).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('cancels metadata preflight on close and prevents a late connection', async () => {
    vi.useFakeTimers();
    const f = fixture();
    let release!: (value: SocketMetadata) => void;
    f.readMetadata.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = expect(f.adapter.list(actor, {})).rejects.toMatchObject({ statusCode: 503 });
    await f.adapter.close();
    await pending;
    release(metadata(false));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.readMetadata).toHaveBeenCalledTimes(1);
    expect(f.primitive).not.toHaveBeenCalled();
    expect(f.service.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('retains a failing delegate close without invoking it again', async () => {
    const f = fixture();
    const error = new Error('close failure');
    f.service.close.mockRejectedValue(error);
    const closed = f.adapter.close();
    await expect(closed).rejects.toBe(error);
    expect(f.adapter.close()).toBe(closed);
    await expect(f.adapter.close()).rejects.toBe(error);
    expect(f.service.close).toHaveBeenCalledTimes(1);
  });
  it('supports a delegate without close', async () => {
    const { close: _close, ...service } = delegate();
    await expect(new RustContactsListAdapter(service, config).close()).resolves.toBeUndefined();
  });
});
