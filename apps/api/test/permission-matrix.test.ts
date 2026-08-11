import { Role, type LoginRequestDto } from '@pacams/shared';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { requireRole } from '../src/guards';
import type { IdentityPrincipal, IdentityService } from '../src/modules/identity/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const VALID_PHONE = '88989678';
const VALID_PASSWORD = 'InitialPassword2026!';
const NEW_PASSWORD = 'ChangedPassword2026!';
const JWT_SECRET = 'test-access-secret-that-is-at-least-32-characters';
const JWT_REFRESH_SECRET = 'test-refresh-secret-that-is-at-least-32-characters';

const principal: IdentityPrincipal = {
  user: {
    id: USER_ID,
    personId: PERSON_ID,
    displayName: 'Test User',
    roles: [Role.Member],
  },
  assignments: [
    {
      role: Role.Member,
      scopeType: null,
      scopeId: null,
    },
  ],
  mustChangePassword: false,
  mfaEnabled: false,
};

const identityService: IdentityService = {
  login(credentials: LoginRequestDto) {
    return Promise.resolve(
      credentials.phone === VALID_PHONE && credentials.password === VALID_PASSWORD
        ? principal
        : null,
    );
  },
  changePassword(input) {
    return Promise.resolve(
      input.userId === USER_ID &&
        input.currentPassword === VALID_PASSWORD &&
        input.newPassword === NEW_PASSWORD
        ? 'changed'
        : 'invalid_credentials',
    );
  },
  getPrincipalById(userId) {
    return Promise.resolve(userId === USER_ID ? principal : null);
  },
  beginMfaSetup() {
    return Promise.resolve('not_found');
  },
  confirmMfaSetup() {
    return Promise.resolve('not_found');
  },
  verifyMfaLogin() {
    return Promise.resolve('not_found');
  },
  disableMfa() {
    return Promise.resolve('not_found');
  },
};

const app = buildApp({
  identityService,
  jwtSecret: JWT_SECRET,
  jwtRefreshSecret: JWT_REFRESH_SECRET,
});

app.get(
  '/matrix/admin-only',
  { preHandler: requireRole(Role.SuperAdmin, Role.Admin) },
  async () => ({ allowed: true }),
);

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign(
    {
      sub: USER_ID,
      tokenType: 'access',
      personId: PERSON_ID,
      roles: [role],
      assignments: [{ role, scopeType: null, scopeId: null }],
      mustChangePassword: false,
    },
    { expiresIn: '15m' },
  );
}

interface MatrixEndpoint {
  name: string;
  expected: Record<Role, number>;
  request: (role: Role, token: string) => InjectOptions;
}

const allowedForAllRoles: Record<Role, number> = {
  [Role.SuperAdmin]: 200,
  [Role.Admin]: 200,
  [Role.GroupLeader]: 200,
  [Role.Member]: 200,
};

const endpoints: MatrixEndpoint[] = [
  {
    name: 'POST /auth/login',
    expected: allowedForAllRoles,
    request: () => ({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: VALID_PHONE, password: VALID_PASSWORD },
    }),
  },
  {
    name: 'POST /auth/change-password',
    expected: {
      [Role.SuperAdmin]: 204,
      [Role.Admin]: 204,
      [Role.GroupLeader]: 204,
      [Role.Member]: 204,
    },
    request: (_role, token) => ({
      method: 'POST',
      url: '/auth/change-password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: VALID_PASSWORD, newPassword: NEW_PASSWORD },
    }),
  },
  {
    name: 'GET /matrix/admin-only',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (_role, token) => ({
      method: 'GET',
      url: '/matrix/admin-only',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
];

describe('permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(role, accessToken(role)));

        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }
});

describe('auth behavior', () => {
  it('returns a 15 minute access token and a refresh token', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: VALID_PHONE, password: VALID_PASSWORD },
    });
    const body = response.json();
    const decoded = app.jwt.decode<{ exp: number; iat: number }>(body.accessToken);

    expect(response.statusCode).toBe(200);
    expect(body.expiresIn).toBe(900);
    expect(body.refreshToken).toEqual(expect.any(String));
    expect(decoded).not.toBeNull();
    expect(decoded!.exp - decoded!.iat).toBe(900);
  });

  it('rejects invalid credentials without identifying the failed field', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phone: VALID_PHONE, password: 'wrong-password' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().message).toBe('Invalid phone or password');
  });

  it('rejects password changes without an access token', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/change-password',
      payload: { currentPassword: VALID_PASSWORD, newPassword: NEW_PASSWORD },
    });

    expect(response.statusCode).toBe(401);
  });
});
