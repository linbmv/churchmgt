import fastifyJwt from '@fastify/jwt';
import { Role, type LoginRequestDto, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { identityRouter } from '../../src/modules/identity/router';
import { generateTotpSecret, totpCode, verifyTotpCode } from '../../src/modules/identity/totp';
import type {
  IdentityPrincipal,
  IdentityService,
  MfaTokenPayload,
} from '../../src/modules/identity/types';

const MEMBER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '33333333-3333-4333-8333-333333333333';
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999';
const PASSWORD = 'CorrectHorse2026!';
const JWT_SECRET = 'test-mfa-access-secret-that-is-at-least-32-characters';
const JWT_REFRESH_SECRET = 'test-mfa-refresh-secret-that-is-at-least-32-characters';

interface AccountState {
  id: UUID;
  phone: string;
  role: Role;
  mfaEnabled: boolean;
  totpSecret: string | null;
}

let accounts: Map<UUID, AccountState>;

function resetAccounts(): void {
  accounts = new Map<UUID, AccountState>([
    [
      MEMBER_ID,
      { id: MEMBER_ID, phone: '88989678', role: Role.Member, mfaEnabled: false, totpSecret: null },
    ],
    [
      ADMIN_ID,
      { id: ADMIN_ID, phone: '88989679', role: Role.Admin, mfaEnabled: false, totpSecret: null },
    ],
  ]);
}

function principalOf(account: AccountState): IdentityPrincipal {
  return {
    user: {
      id: account.id,
      personId: PERSON_ID,
      displayName: 'Test User',
      roles: [account.role],
    },
    assignments: [{ role: account.role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
    mfaEnabled: account.mfaEnabled,
  };
}

const identityService: IdentityService = {
  login(credentials: LoginRequestDto) {
    const account = [...accounts.values()].find((entry) => entry.phone === credentials.phone);
    return Promise.resolve(
      account && credentials.password === PASSWORD ? principalOf(account) : null,
    );
  },
  changePassword() {
    return Promise.resolve('invalid_credentials');
  },
  getPrincipalById(userId) {
    const account = accounts.get(userId);
    return Promise.resolve(account ? principalOf(account) : null);
  },
  beginMfaSetup(userId) {
    const account = accounts.get(userId);
    if (!account) return Promise.resolve('not_found');
    if (account.mfaEnabled) return Promise.resolve('already_enabled');

    account.totpSecret = generateTotpSecret();
    return Promise.resolve({ secret: account.totpSecret, accountLabel: account.phone });
  },
  confirmMfaSetup(userId, code) {
    const account = accounts.get(userId);
    if (!account) return Promise.resolve('not_found');
    if (account.mfaEnabled || !account.totpSecret) return Promise.resolve('not_pending');
    if (!verifyTotpCode(account.totpSecret, code)) return Promise.resolve('invalid_code');

    account.mfaEnabled = true;
    return Promise.resolve('enabled');
  },
  verifyMfaLogin(userId, code) {
    const account = accounts.get(userId);
    if (!account) return Promise.resolve('not_found');
    if (!account.mfaEnabled || !account.totpSecret) return Promise.resolve('not_enabled');
    return Promise.resolve(verifyTotpCode(account.totpSecret, code) ? 'verified' : 'invalid_code');
  },
  disableMfa(userId, code) {
    const account = accounts.get(userId);
    if (!account) return Promise.resolve('not_found');
    if (!account.mfaEnabled || !account.totpSecret) return Promise.resolve('not_enabled');
    if (!verifyTotpCode(account.totpSecret, code)) return Promise.resolve('invalid_code');

    account.mfaEnabled = false;
    account.totpSecret = null;
    return Promise.resolve('disabled');
  },
};

const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(identityRouter, {
  prefix: '/auth',
  identityService,
  refreshSecret: JWT_REFRESH_SECRET,
});

beforeAll(async () => app.ready());
afterAll(async () => app.close());
beforeEach(resetAccounts);

function accessToken(userId: UUID, role: Role): string {
  return app.jwt.sign({
    sub: userId,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

function currentCode(userId: UUID): string {
  const secret = accounts.get(userId)?.totpSecret;
  if (!secret) throw new Error('No TOTP secret provisioned');
  return totpCode(secret);
}

function enableMfa(userId: UUID): void {
  const account = accounts.get(userId)!;
  account.totpSecret = generateTotpSecret();
  account.mfaEnabled = true;
}

async function login(phone: string) {
  return app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { phone, password: PASSWORD },
  });
}

describe('POST /auth/login with MFA', () => {
  it('returns a full session when MFA is disabled', async () => {
    const result = await login('88989678');

    expect(result.statusCode).toBe(200);
    const body = result.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.mfaEnabled).toBe(false);
    expect(body.mfaSetupRequired).toBe(false);
    expect(body.user.mfaEnabled).toBe(false);
  });

  it('flags mfaSetupRequired for privileged accounts without MFA', async () => {
    const result = await login('88989679');

    expect(result.statusCode).toBe(200);
    expect(result.json().mfaSetupRequired).toBe(true);
  });

  it('returns an MFA challenge instead of tokens when MFA is enabled', async () => {
    enableMfa(MEMBER_ID);

    const result = await login('88989678');

    expect(result.statusCode).toBe(200);
    const body = result.json();
    expect(body).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
    expect(body.accessToken).toBeUndefined();

    const decoded = app.jwt.verify<MfaTokenPayload>(body.mfaToken);
    expect(decoded.tokenType).toBe('mfa');
    expect(decoded.sub).toBe(MEMBER_ID);
  });
});

describe('POST /auth/mfa/setup', () => {
  it('returns secret and otpauth URL for an authenticated user', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/setup',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
    });

    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('no-store');
    const body = result.json();
    expect(body.secret).toMatch(/^[A-Z2-7]+$/u);
    expect(body.otpauthUrl).toContain(`secret=${body.secret}`);
    expect(body.otpauthUrl.startsWith('otpauth://totp/')).toBe(true);
    expect(accounts.get(MEMBER_ID)?.totpSecret).toBe(body.secret);
    expect(accounts.get(MEMBER_ID)?.mfaEnabled).toBe(false);
  });

  it('rejects when MFA is already enabled', async () => {
    enableMfa(MEMBER_ID);

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/setup',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
    });

    expect(result.statusCode).toBe(409);
  });

  it('requires authentication', async () => {
    const result = await app.inject({ method: 'POST', url: '/auth/mfa/setup' });

    expect(result.statusCode).toBe(401);
  });
});

describe('POST /auth/mfa/verify (setup confirmation)', () => {
  async function beginSetup(): Promise<void> {
    await app.inject({
      method: 'POST',
      url: '/auth/mfa/setup',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
    });
  }

  it('enables MFA with a valid code', async () => {
    await beginSetup();

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: currentCode(MEMBER_ID) },
    });

    expect(result.statusCode).toBe(204);
    expect(accounts.get(MEMBER_ID)?.mfaEnabled).toBe(true);
  });

  it('rejects an invalid code', async () => {
    await beginSetup();
    const wrongCode = currentCode(MEMBER_ID) === '000000' ? '000001' : '000000';

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: wrongCode },
    });

    expect(result.statusCode).toBe(401);
    expect(accounts.get(MEMBER_ID)?.mfaEnabled).toBe(false);
  });

  it('rejects when no setup is pending', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: '123456' },
    });

    expect(result.statusCode).toBe(409);
  });

  it('rejects malformed codes at the schema level', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: 'abcdef' },
    });

    expect(result.statusCode).toBe(400);
  });

  it('requires authentication when no mfaToken is supplied', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { code: '123456' },
    });

    expect(result.statusCode).toBe(401);
  });
});

describe('POST /auth/mfa/verify (login challenge)', () => {
  async function challengeToken(): Promise<string> {
    enableMfa(MEMBER_ID);
    const result = await login('88989678');
    return result.json().mfaToken as string;
  }

  it('exchanges a valid code for a full session', async () => {
    const mfaToken = await challengeToken();

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken, code: currentCode(MEMBER_ID) },
    });

    expect(result.statusCode).toBe(200);
    const body = result.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.expiresIn).toBe(15 * 60);
    expect(body.mfaEnabled).toBe(true);
    expect(body.user).toMatchObject({ id: MEMBER_ID, mfaEnabled: true });
  });

  it('rejects an invalid code', async () => {
    const mfaToken = await challengeToken();
    const wrongCode = currentCode(MEMBER_ID) === '000000' ? '000001' : '000000';

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken, code: wrongCode },
    });

    expect(result.statusCode).toBe(401);
  });

  it('rejects a garbage mfaToken', async () => {
    enableMfa(MEMBER_ID);

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken: 'not-a-jwt', code: currentCode(MEMBER_ID) },
    });

    expect(result.statusCode).toBe(401);
  });

  it('rejects an access token passed as mfaToken', async () => {
    enableMfa(MEMBER_ID);

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: {
        mfaToken: accessToken(MEMBER_ID, Role.Member),
        code: currentCode(MEMBER_ID),
      },
    });

    expect(result.statusCode).toBe(401);
  });

  it('rejects a challenge for a deactivated account', async () => {
    const mfaToken = app.jwt.sign({ sub: UNKNOWN_ID, tokenType: 'mfa' }, { expiresIn: '5m' });

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken, code: '123456' },
    });

    expect(result.statusCode).toBe(401);
  });
});

describe('POST /auth/mfa/disable', () => {
  it('disables MFA with a valid code', async () => {
    enableMfa(MEMBER_ID);

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/disable',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: currentCode(MEMBER_ID) },
    });

    expect(result.statusCode).toBe(204);
    expect(accounts.get(MEMBER_ID)?.mfaEnabled).toBe(false);
    expect(accounts.get(MEMBER_ID)?.totpSecret).toBeNull();
  });

  it('rejects an invalid code', async () => {
    enableMfa(MEMBER_ID);
    const wrongCode = currentCode(MEMBER_ID) === '000000' ? '000001' : '000000';

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/disable',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: wrongCode },
    });

    expect(result.statusCode).toBe(401);
    expect(accounts.get(MEMBER_ID)?.mfaEnabled).toBe(true);
  });

  it('forbids privileged accounts from disabling MFA', async () => {
    enableMfa(ADMIN_ID);

    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/disable',
      headers: { authorization: `Bearer ${accessToken(ADMIN_ID, Role.Admin)}` },
      payload: { code: currentCode(ADMIN_ID) },
    });

    expect(result.statusCode).toBe(403);
    expect(accounts.get(ADMIN_ID)?.mfaEnabled).toBe(true);
  });

  it('rejects when MFA is not enabled', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/disable',
      headers: { authorization: `Bearer ${accessToken(MEMBER_ID, Role.Member)}` },
      payload: { code: '123456' },
    });

    expect(result.statusCode).toBe(409);
  });

  it('requires authentication', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/auth/mfa/disable',
      payload: { code: '123456' },
    });

    expect(result.statusCode).toBe(401);
  });
});
