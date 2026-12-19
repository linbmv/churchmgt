import { lstat } from 'node:fs/promises';
import {
  request as httpRequest,
  type ClientRequest,
  type IncomingMessage,
  type RequestOptions,
} from 'node:http';
import { dirname } from 'node:path';

import { PersonType, Role, type ContactListResponseDto } from '@pacams/shared';

import { isContactAdministrator, isContactGroupLeader } from './access';
import {
  validateContactsBackendConfig,
  type ContactsBackendConfig,
  type RustContactsConfig,
} from './rust-adapter-config';
import { contactHttpError } from './service';
import type { ContactActor, ContactsService } from './types';

export const CONTACTS_LIST_INTERNAL_PATH = '/internal/contacts/list';
export type ClosableContactsService = ContactsService & { close?: () => Promise<void> };

export interface SocketMetadata {
  uid: number;
  mode: number;
  isSocket(): boolean;
  isDirectory(): boolean;
}

export interface RustContactsDependencies {
  request?: (
    options: RequestOptions,
    response: (response: IncomingMessage) => void,
  ) => ClientRequest;
  readMetadata?: (path: string) => Promise<SocketMetadata>;
}

function backendError(statusCode = 502): Error {
  return contactHttpError(
    statusCode,
    statusCode === 403 ? 'CONTACTS_BACKEND_FORBIDDEN' : 'CONTACTS_BACKEND_UNAVAILABLE',
    statusCode === 403
      ? 'Contacts list backend denied request'
      : 'Contacts list backend unavailable',
  );
}

function exactObject(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function uuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
  );
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validateList(
  value: unknown,
  actor: ContactActor,
  page: number,
  pageSize: number,
): ContactListResponseDto {
  if (
    !exactObject(value, ['items', 'pagination']) ||
    !Array.isArray(value.items) ||
    !exactObject(value.pagination, ['page', 'pageSize', 'total', 'totalPages'])
  )
    throw backendError();
  const pagination = value.pagination;
  if (
    !natural(pagination.page) ||
    pagination.page !== page ||
    !natural(pagination.pageSize) ||
    pagination.pageSize !== pageSize ||
    !natural(pagination.total) ||
    !natural(pagination.totalPages) ||
    pagination.totalPages !== Math.ceil(pagination.total / pageSize) ||
    value.items.length > pageSize ||
    value.items.length > pagination.total
  )
    throw backendError();

  const fullPhone = isContactAdministrator(actor) || isContactGroupLeader(actor);
  const phoneKey = fullPhone ? 'primaryPhone' : 'maskedPhone';
  const ids = new Set<string>();
  for (const item of value.items) {
    if (
      !exactObject(item, ['id', 'displayName', 'personType', 'groupIds', phoneKey]) ||
      !uuid(item.id) ||
      ids.has(item.id) ||
      typeof item.displayName !== 'string' ||
      !Object.values(PersonType).includes(item.personType as PersonType) ||
      !Array.isArray(item.groupIds) ||
      !item.groupIds.every(uuid)
    )
      throw backendError();
    ids.add(item.id);
    const phone = item[phoneKey];
    // maskPhone uses UTF-16 slice lengths, including short and whitespace-only phones.
    if (
      phone !== null &&
      (typeof phone !== 'string' ||
        (!fullPhone && !/^(?:\*{4,6}|[\s\S]{3}\*{4}[\s\S]{4})$/.test(phone)))
    )
      throw backendError();
    if (!fullPhone && item.id !== actor.personId) throw backendError();
  }
  return value as unknown as ContactListResponseDto;
}

/** A single bounded request. Metadata preflight is subject to TOCTOU; it is not peer identity. */
export class RustContactsListAdapter implements ContactsService {
  private readonly config: RustContactsConfig;
  private readonly request: NonNullable<RustContactsDependencies['request']>;
  private readonly readMetadata: NonNullable<RustContactsDependencies['readMetadata']>;
  private readonly pending = new Set<() => void>();
  private closed = false;
  private closePromise: Promise<void> | undefined;

  constructor(
    private readonly delegate: ClosableContactsService,
    config: RustContactsConfig,
    dependencies: RustContactsDependencies = {},
  ) {
    const validated = validateContactsBackendConfig(config);
    if (validated.mode !== 'rust') throw new Error('Rust contacts adapter requires rust mode');
    this.config = validated;
    this.request = dependencies.request ?? httpRequest;
    this.readMetadata = dependencies.readMetadata ?? lstat;
  }

  list(...[actor, query]: Parameters<ContactsService['list']>): Promise<ContactListResponseDto> {
    if (this.closed) return Promise.reject(backendError(503));
    if (!actor.roles.some((role) => Object.values(Role).includes(role))) {
      return Promise.reject(backendError(403));
    }
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(query.pageSize ?? 20)));
    const body = JSON.stringify({
      actor: {
        userId: actor.userId,
        personId: actor.personId,
        roles: actor.roles,
        assignments: actor.assignments.map(({ role, scopeType, scopeId }) => ({
          role,
          scopeType,
          scopeId,
        })),
      },
      query: { q: query.q, group: query.group, type: query.type, page, pageSize },
    });

    return new Promise((resolve, reject) => {
      let settled = false;
      let request: ClientRequest | undefined;
      let response: IncomingMessage | undefined;
      const finish = (error?: Error, result?: ContactListResponseDto) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.pending.delete(cancel);
        if (error) {
          request?.destroy();
          response?.destroy();
          reject(error);
        } else {
          resolve(result!);
        }
      };
      const cancel = () => finish(backendError(503));
      const timer = setTimeout(() => finish(backendError(504)), this.config.timeoutMs);
      this.pending.add(cancel);

      void (async () => {
        try {
          await this.checkMetadata(() => !settled);
          if (settled) return;
          request = this.request(
            {
              socketPath: this.config.socketPath,
              path: CONTACTS_LIST_INTERNAL_PATH,
              method: 'POST',
              agent: false,
              maxHeaderSize: 8192,
              headers: {
                'content-type': 'application/json',
                accept: 'application/json',
                'content-length': Buffer.byteLength(body),
                connection: 'close',
              },
            },
            (incoming) => {
              response = incoming;
              incoming.on('error', () => finish(backendError()));
              if (settled) {
                incoming.destroy();
                return;
              }
              if (incoming.statusCode !== 200) {
                finish(backendError(incoming.statusCode === 403 ? 403 : 502));
                return;
              }
              const lengthHeader = incoming.headers['content-length'];
              const length = lengthHeader === undefined ? undefined : Number(lengthHeader);
              if (
                !/^application\/json(?:\s*;.*)?$/i.test(incoming.headers['content-type'] ?? '') ||
                (incoming.headers['content-encoding'] !== undefined &&
                  incoming.headers['content-encoding'] !== 'identity') ||
                (lengthHeader !== undefined &&
                  (!/^\d+$/.test(lengthHeader) ||
                    !Number.isSafeInteger(length) ||
                    length! > this.config.maxResponseBytes))
              ) {
                finish(backendError());
                return;
              }
              let bytes = 0;
              const chunks: Buffer[] = [];
              incoming.on('data', (chunk: Buffer) => {
                if (settled) return;
                bytes += chunk.length;
                if (bytes > this.config.maxResponseBytes) {
                  finish(backendError());
                  return;
                }
                chunks.push(chunk);
              });
              incoming.on('aborted', () => finish(backendError()));
              incoming.on('close', () => {
                if (!incoming.complete) finish(backendError());
              });
              incoming.on('end', () => {
                if (settled) return;
                if (!incoming.complete || (length !== undefined && bytes !== length)) {
                  finish(backendError());
                  return;
                }
                try {
                  const json: unknown = JSON.parse(
                    new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)),
                  );
                  finish(undefined, validateList(json, actor, page, pageSize));
                } catch {
                  finish(backendError());
                }
              });
            },
          );
          request.on('error', () => finish(backendError()));
          request.end(body);
        } catch {
          finish(backendError());
        }
      })();
    });
  }

  create(...args: Parameters<ContactsService['create']>): ReturnType<ContactsService['create']> {
    return this.delegate.create(...args);
  }
  get(...args: Parameters<ContactsService['get']>): ReturnType<ContactsService['get']> {
    return this.delegate.get(...args);
  }
  update(...args: Parameters<ContactsService['update']>): ReturnType<ContactsService['update']> {
    return this.delegate.update(...args);
  }
  archive(...args: Parameters<ContactsService['archive']>): ReturnType<ContactsService['archive']> {
    return this.delegate.archive(...args);
  }
  reveal(...args: Parameters<ContactsService['reveal']>): ReturnType<ContactsService['reveal']> {
    return this.delegate.reveal(...args);
  }

  close(): Promise<void> {
    if (!this.closePromise) {
      this.closed = true;
      for (const cancel of this.pending) cancel();
      this.closePromise = Promise.resolve().then(() => this.delegate.close?.());
    }
    return this.closePromise;
  }

  private async checkMetadata(active: () => boolean): Promise<void> {
    const parent = await this.readMetadata(dirname(this.config.socketPath));
    if (!active()) return;
    if (
      !parent.isDirectory() ||
      parent.uid !== this.config.expectedUid ||
      (parent.mode & 0o077) !== 0
    ) {
      throw backendError();
    }
    const socket = await this.readMetadata(this.config.socketPath);
    if (
      !socket.isSocket() ||
      socket.uid !== this.config.expectedUid ||
      (socket.mode & 0o077) !== 0
    ) {
      throw backendError();
    }
  }
}

export function selectContactsService(
  delegate: ClosableContactsService,
  config: ContactsBackendConfig = { mode: 'node' },
  dependencies?: RustContactsDependencies,
): ClosableContactsService {
  const validated = validateContactsBackendConfig(config);
  return validated.mode === 'node'
    ? delegate
    : new RustContactsListAdapter(delegate, validated, dependencies);
}
