import fastifyJwt from '@fastify/jwt';
import { Role, type LoginRequestDto, type UUID } from '@pacams/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { getAccessTokenTtlSeconds, getTrustProxy } from '../../src/config/env';
import { resolveSeedAdminConfig } from '../../src/db/seed';
import {
  declaredDataRows,
  MAX_CONTACT_IMPORT_ROWS,
  SheetJsContactWorkbookCodec,
} from '../../src/modules/imports/workbook';
import { AuthRateLimiter, type AuthRateLimitRules } from '../../src/modules/identity/rate-limit';
import { identityRouter } from '../../src/modules/identity/router';
import type {
  AuthAuditEvent,
  IdentityPrincipal,
  IdentityService,
} from '../../src/modules/identity/types';

const USER_ID = '11111111-1111-4111-8111-111111111111' as UUID;
const PERSON_ID = '22222222-2222-4222-8222-222222222222' as UUID;
const PHONE = '90000001';
const PASSWORD = 'correct-password-1';

const principal: IdentityPrincipal = {
  user: { id: USER_ID, personId: PERSON_ID, displayName: 'Test User', roles: [Role.Member] },
  assignments: [{ role: Role.Member, scopeType: null, scopeId: null }],
  mustChangePassword: false,
  mfaEnabled: false,
};

const RULES: AuthRateLimitRules = {
  login: { maxFailures: 3, windowMs: 60_000, lockMs: 120_000 },
  loginIp: { maxFailures: 100, windowMs: 60_000, lockMs: 120_000 },
  mfa: { maxFailures: 3, windowMs: 60_000, lockMs: 120_000 },
  changePassword: { maxFailures: 2, windowMs: 60_000, lockMs: 120_000 },
};

function fakeIdentityService(overrides: Partial<IdentityService> = {}): IdentityService {
  return {
    login: (credentials: LoginRequestDto) =>
      Promise.resolve(
        credentials.phone === PHONE && credentials.password === PASSWORD ? principal : null,
      ),
    changePassword: (input) =>
      Promise.resolve(input.currentPassword === PASSWORD ? 'changed' : 'invalid_credentials'),
    getPrincipalById: () => Promise.resolve(principal),
    beginMfaSetup: () => Promise.resolve('not_found'),
    confirmMfaSetup: () => Promise.resolve('invalid_code'),
    verifyMfaLogin: (_userId, code) =>
      Promise.resolve(code === '123456' ? 'verified' : 'invalid_code'),
    disableMfa: () => Promise.resolve('invalid_code'),
    ...overrides,
  };
}

describe('auth rate limiting', () => {
  let app: FastifyInstance | undefined;
  let now = 1_000_000;
  let auditEvents: AuthAuditEvent[] = [];

  async function buildTestApp(): Promise<FastifyInstance> {
    now = 1_000_000;
    auditEvents = [];
    app = Fastify();
    void app.register(fastifyJwt, { secret: 'test-secret-test-secret-test-secret' });
    void app.register(identityRouter, {
      prefix: '/auth',
      identityService: fakeIdentityService(),
      rateLimitRules: RULES,
      rateLimiter: new AuthRateLimiter(() => now),
      recordAuthAudit: (event) => {
        auditEvents.push(event);
        return Promise.resolve();
      },
    });
    await app.ready();
    return app;
  }

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  function login(instance: FastifyInstance, phone: string, password: string) {
    return instance.inject({ method: 'POST', url: '/auth/login', payload: { phone, password } });
  }

  it('locks login after repeated failures, with Retry-After and no account enumeration', async () => {
    const instance = await buildTestApp();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await login(instance, PHONE, 'wrong')).statusCode).toBe(401);
    }

    // Even the correct password is refused while locked.
    const locked = await login(instance, PHONE, PASSWORD);
    expect(locked.statusCode).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);

    // A non-existent account locks identically: same status and body shape.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await login(instance, '90000099', 'wrong')).statusCode).toBe(401);
    }
    const lockedUnknown = await login(instance, '90000099', 'wrong');
    expect(lockedUnknown.statusCode).toBe(429);
    expect(lockedUnknown.json()).toEqual(locked.json());

    // After the lock expires the correct password works again.
    now += 121_000;
    const ok = await login(instance, PHONE, PASSWORD);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().refreshToken).toBeUndefined();
    expect(ok.json().expiresIn).toBe(8 * 60 * 60);
  });

  it('clears the failure count on successful login', async () => {
    const instance = await buildTestApp();

    await login(instance, PHONE, 'wrong');
    await login(instance, PHONE, 'wrong');
    expect((await login(instance, PHONE, PASSWORD)).statusCode).toBe(200);
    await login(instance, PHONE, 'wrong');
    await login(instance, PHONE, 'wrong');
    // Two failures after the success: not yet locked.
    expect((await login(instance, PHONE, PASSWORD)).statusCode).toBe(200);
  });

  it('locks MFA verification after repeated wrong codes and audits outcomes', async () => {
    const instance = await buildTestApp();
    const mfaToken = instance.jwt.sign({ sub: USER_ID, tokenType: 'mfa' }, { expiresIn: '5m' });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await instance.inject({
        method: 'POST',
        url: '/auth/mfa/verify',
        payload: { mfaToken, code: '000000' },
      });
      expect(result.statusCode).toBe(401);
    }

    const locked = await instance.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken, code: '123456' },
    });
    expect(locked.statusCode).toBe(429);
    expect(auditEvents.filter((event) => event.action === 'auth.mfa.failure')).toHaveLength(3);

    now += 121_000;
    const ok = await instance.inject({
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { mfaToken, code: '123456' },
    });
    expect(ok.statusCode).toBe(200);
    expect(auditEvents.map((event) => event.action)).toContain('auth.mfa.success');
    expect(auditEvents.map((event) => event.action)).toContain('auth.login.success');
  });

  it('locks change-password after repeated wrong current passwords and audits', async () => {
    const instance = await buildTestApp();
    const accessToken = instance.jwt.sign({
      sub: USER_ID,
      tokenType: 'access',
      personId: PERSON_ID,
      roles: [Role.Member],
      assignments: [],
      mustChangePassword: false,
    });
    const attempt = (currentPassword: string) =>
      instance.inject({
        method: 'POST',
        url: '/auth/change-password',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { currentPassword, newPassword: 'new-password-12345' },
      });

    expect((await attempt('wrong')).statusCode).toBe(401);
    expect((await attempt('wrong')).statusCode).toBe(401);
    expect((await attempt(PASSWORD)).statusCode).toBe(429);
    expect(
      auditEvents.filter((event) => event.action === 'auth.change_password.failure'),
    ).toHaveLength(2);

    now += 121_000;
    expect((await attempt(PASSWORD)).statusCode).toBe(204);
    expect(auditEvents.map((event) => event.action)).toContain('auth.change_password.success');
  });

  it('records login success in the audit sink', async () => {
    const instance = await buildTestApp();
    expect((await login(instance, PHONE, PASSWORD)).statusCode).toBe(200);
    expect(auditEvents).toEqual([
      expect.objectContaining({ actorUserId: USER_ID, action: 'auth.login.success' }),
    ]);
  });
});

describe('seed admin config', () => {
  it('skips creation with a warning when SEED_ADMIN_PHONE is unset', () => {
    const result = resolveSeedAdminConfig({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.warning).toContain('SEED_ADMIN_PHONE');
  });

  it('rejects invalid phone and short password', () => {
    expect(resolveSeedAdminConfig({ SEED_ADMIN_PHONE: 'abc' }).ok).toBe(false);
    expect(
      resolveSeedAdminConfig({ SEED_ADMIN_PHONE: PHONE, SEED_ADMIN_PASSWORD: 'short' }).ok,
    ).toBe(false);
  });

  it('accepts env-injected phone, optional password and name', () => {
    const generated = resolveSeedAdminConfig({ SEED_ADMIN_PHONE: ` ${PHONE} ` });
    expect(generated).toEqual({
      ok: true,
      config: { phone: PHONE, name: 'Initial Super Admin', password: null },
    });

    const provided = resolveSeedAdminConfig({
      SEED_ADMIN_PHONE: PHONE,
      SEED_ADMIN_PASSWORD: 'a-long-enough-password',
      SEED_ADMIN_NAME: 'Admin',
    });
    expect(provided.ok && provided.config.password).toBe('a-long-enough-password');
    expect(provided.ok && provided.config.name).toBe('Admin');
  });
});

describe('env config', () => {
  it('defaults access token TTL to 8 hours and validates overrides', () => {
    expect(getAccessTokenTtlSeconds({})).toBe(8 * 60 * 60);
    expect(getAccessTokenTtlSeconds({ ACCESS_TOKEN_TTL_SECONDS: '3600' })).toBe(3600);
    expect(() => getAccessTokenTtlSeconds({ ACCESS_TOKEN_TTL_SECONDS: '60' })).toThrow();
    expect(() => getAccessTokenTtlSeconds({ ACCESS_TOKEN_TTL_SECONDS: 'abc' })).toThrow();
  });

  it('trusts proxies only when explicitly configured with a hop count', () => {
    expect(getTrustProxy({})).toBe(false);
    expect(getTrustProxy({ TRUST_PROXY: 'false' })).toBe(false);
    expect(getTrustProxy({ TRUST_PROXY: 'true' })).toBe(1);
    expect(getTrustProxy({ TRUST_PROXY: '2' })).toBe(2);
    expect(() => getTrustProxy({ TRUST_PROXY: 'yes' })).toThrow();
  });
});

describe('xlsx import row limit', () => {
  it('parses declared sheet ranges', () => {
    expect(declaredDataRows('A1:O5001')).toBe(5000);
    expect(declaredDataRows('A1:O5002')).toBe(5001);
    expect(declaredDataRows('A1')).toBe(0);
    expect(declaredDataRows(undefined)).toBeNull();
    expect(declaredDataRows('garbage')).toBeNull();
  });

  it('rejects workbooks with more than the row cap', async () => {
    const codec = new SheetJsContactWorkbookCodec();
    const rows = Array.from({ length: MAX_CONTACT_IMPORT_ROWS + 1 }, (_, index) => ({
      姓名: `合成${index}`,
    }));
    const bytes = await codec.writeExport(rows);

    await expect(codec.parse(bytes)).rejects.toMatchObject({
      code: 'IMPORT_TOO_MANY_ROWS',
      statusCode: 400,
    });
  });

  it('accepts workbooks at the row cap', async () => {
    const codec = new SheetJsContactWorkbookCodec();
    const rows = Array.from({ length: MAX_CONTACT_IMPORT_ROWS }, (_, index) => ({
      姓名: `合成${index}`,
    }));
    const bytes = await codec.writeExport(rows);

    await expect(codec.parse(bytes)).resolves.toHaveLength(MAX_CONTACT_IMPORT_ROWS);
  });
});
