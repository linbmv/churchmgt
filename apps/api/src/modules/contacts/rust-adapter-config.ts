import { dirname, isAbsolute, normalize } from 'node:path';

export interface RustContactsConfig {
  mode: 'rust';
  socketPath: string;
  expectedUid: number;
  timeoutMs: number;
  maxResponseBytes: number;
}

export type ContactsBackendConfig = { mode: 'node' } | RustContactsConfig;

function invalidConfig(): never {
  throw new Error('Invalid contacts list backend configuration');
}

/** Trusted server configuration only. Never populate this from an HTTP request. */
export function validateContactsBackendConfig(
  config: ContactsBackendConfig,
): ContactsBackendConfig {
  if (config?.mode === 'node') return { mode: 'node' };
  if (
    config?.mode !== 'rust' ||
    typeof config.socketPath !== 'string' ||
    !isAbsolute(config.socketPath) ||
    normalize(config.socketPath) !== config.socketPath ||
    config.socketPath.includes('\0') ||
    config.socketPath.endsWith('/') ||
    dirname(config.socketPath) === '/' ||
    Buffer.byteLength(config.socketPath) > 103 ||
    !Number.isSafeInteger(config.expectedUid) ||
    config.expectedUid < 0 ||
    config.expectedUid > 4_294_967_294 ||
    !Number.isSafeInteger(config.timeoutMs) ||
    config.timeoutMs < 1 ||
    config.timeoutMs > 60_000 ||
    !Number.isSafeInteger(config.maxResponseBytes) ||
    config.maxResponseBytes < 1 ||
    config.maxResponseBytes > 8_388_608
  )
    invalidConfig();

  return Object.freeze({
    mode: 'rust',
    socketPath: config.socketPath,
    expectedUid: config.expectedUid,
    timeoutMs: config.timeoutMs,
    maxResponseBytes: config.maxResponseBytes,
  });
}

export function contactsBackendFromEnv(env: NodeJS.ProcessEnv): ContactsBackendConfig {
  const mode = env.CONTACTS_LIST_BACKEND ?? 'node';
  if (mode === 'node') return { mode };
  if (mode !== 'rust') invalidConfig();
  const integer = (key: string): number => {
    const value = env[key];
    if (!value || !/^\d+$/.test(value)) invalidConfig();
    return Number(value);
  };
  return validateContactsBackendConfig({
    mode,
    socketPath: env.CONTACTS_RUST_SOCKET_PATH ?? '',
    expectedUid: integer('CONTACTS_RUST_EXPECTED_UID'),
    timeoutMs: integer('CONTACTS_RUST_TIMEOUT_MS'),
    maxResponseBytes: integer('CONTACTS_RUST_MAX_RESPONSE_BYTES'),
  });
}
