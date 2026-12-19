import { Role, type LoginRequestDto, type LoginResponseDto } from '@pacams/shared';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import { getAccessTokenPayload, requireAuthentication } from '../../guards';
import {
  AuthRateLimiter,
  DEFAULT_AUTH_RATE_LIMIT_RULES,
  type AuthRateLimitRules,
} from './rate-limit';
import { buildOtpauthUrl } from './totp';
import type {
  AccessTokenPayload,
  AuthAuditEvent,
  AuthAuditRecorder,
  IdentityPrincipal,
  IdentityService,
  MfaTokenPayload,
} from './types';

const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 8 * 60 * 60;
const MFA_TOKEN_TTL = '5m';
const PRIVILEGED_ROLES = new Set<Role>([Role.SuperAdmin, Role.Admin]);

interface IdentityRouterOptions {
  identityService: IdentityService;
  /** Access token lifetime; defaults to 8 hours (no refresh flow). */
  accessTokenTtlSeconds?: number;
  /** Injectable for tests; defaults to DEFAULT_AUTH_RATE_LIMIT_RULES. */
  rateLimitRules?: AuthRateLimitRules;
  rateLimiter?: AuthRateLimiter;
  /** Best-effort auth audit sink; failures never break authentication. */
  recordAuthAudit?: AuthAuditRecorder | undefined;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

interface MfaVerifyBody {
  code: string;
  mfaToken?: string;
}

interface MfaCodeBody {
  code: string;
}

type MfaAwareUser = LoginResponseDto['user'] & { mfaEnabled: boolean };

type MfaLoginSession = Omit<LoginResponseDto, 'user'> & {
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  mfaSetupRequired: boolean;
  user: MfaAwareUser;
};

interface MfaChallengeResponse {
  mfaRequired: true;
  mfaToken: string;
}

type LoginResponse = MfaLoginSession | MfaChallengeResponse;

interface MfaSetupResponse {
  secret: string;
  otpauthUrl: string;
}

const loginBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['phone', 'password'],
  properties: {
    phone: { type: 'string', minLength: 6, maxLength: 32 },
    password: { type: 'string', minLength: 1, maxLength: 256 },
  },
} as const;

const changePasswordBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['currentPassword', 'newPassword'],
  properties: {
    currentPassword: { type: 'string', minLength: 1, maxLength: 256 },
    newPassword: { type: 'string', minLength: 12, maxLength: 256 },
  },
} as const;

const mfaVerifyBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['code'],
  properties: {
    code: { type: 'string', pattern: '^\\d{6}$' },
    mfaToken: { type: 'string', minLength: 1, maxLength: 2048 },
  },
} as const;

const mfaCodeBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['code'],
  properties: {
    code: { type: 'string', pattern: '^\\d{6}$' },
  },
} as const;

function httpError(reply: FastifyReply, statusCode: number, error: string, message: string) {
  return reply.code(statusCode).send({ error, message, statusCode } as never);
}

function hasPrivilegedRole(roles: Role[]): boolean {
  return roles.some((role) => PRIVILEGED_ROLES.has(role));
}

export const identityRouter: FastifyPluginAsync<IdentityRouterOptions> = async (app, options) => {
  const accessTokenTtlSeconds = options.accessTokenTtlSeconds ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
  const rules = options.rateLimitRules ?? DEFAULT_AUTH_RATE_LIMIT_RULES;
  const limiter = options.rateLimiter ?? new AuthRateLimiter();

  async function audit(event: AuthAuditEvent): Promise<void> {
    if (!options.recordAuthAudit) return;
    try {
      await options.recordAuthAudit(event);
    } catch (error) {
      app.log.warn({ err: error, action: event.action }, 'auth audit write failed');
    }
  }

  /** Returns a 429 reply when any key is locked, otherwise null. */
  function rateLimited(reply: FastifyReply, keys: string[]) {
    const retryAfter = Math.max(0, ...keys.map((key) => limiter.retryAfterSeconds(key)));
    if (retryAfter === 0) return null;
    reply.header('Retry-After', String(retryAfter));
    // Same body regardless of whether the account exists: no enumeration.
    return httpError(reply, 429, 'Too Many Requests', 'Too many attempts. Try again later.');
  }

  function issueSession(principal: IdentityPrincipal): MfaLoginSession {
    const accessPayload: AccessTokenPayload = {
      sub: principal.user.id,
      tokenType: 'access',
      personId: principal.user.personId,
      roles: principal.user.roles,
      assignments: principal.assignments,
      mustChangePassword: principal.mustChangePassword,
    };
    const accessToken = app.jwt.sign(accessPayload, { expiresIn: accessTokenTtlSeconds });

    return {
      accessToken,
      expiresIn: accessTokenTtlSeconds,
      user: { ...principal.user, mfaEnabled: principal.mfaEnabled },
      mustChangePassword: principal.mustChangePassword,
      mfaEnabled: principal.mfaEnabled,
      mfaSetupRequired: !principal.mfaEnabled && hasPrivilegedRole(principal.user.roles),
    };
  }

  app.post<{ Body: LoginRequestDto; Reply: LoginResponse }>(
    '/login',
    { schema: { body: loginBodySchema } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      const identifierKey = `login:${request.ip}:${request.body.phone.trim()}`;
      const ipKey = `login-ip:${request.ip}`;
      const limited = rateLimited(reply, [identifierKey, ipKey]);
      if (limited) return limited;

      const principal = await options.identityService.login(request.body);

      if (!principal) {
        limiter.recordFailure(identifierKey, rules.login);
        limiter.recordFailure(ipKey, rules.loginIp);
        return httpError(reply, 401, 'Unauthorized', 'Invalid phone or password');
      }

      limiter.recordSuccess(identifierKey);

      if (principal.mfaEnabled) {
        const mfaPayload: MfaTokenPayload = {
          sub: principal.user.id,
          tokenType: 'mfa',
        };
        const mfaToken = app.jwt.sign(mfaPayload, { expiresIn: MFA_TOKEN_TTL });

        return reply.send({ mfaRequired: true, mfaToken });
      }

      await audit({
        actorUserId: principal.user.id,
        action: 'auth.login.success',
        ip: request.ip,
      });
      return reply.send(issueSession(principal));
    },
  );

  app.post<{ Body: ChangePasswordBody }>(
    '/change-password',
    {
      schema: { body: changePasswordBodySchema },
      preHandler: requireAuthentication,
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      const key = `change-password:${request.ip}:${request.user.sub}`;
      const limited = rateLimited(reply, [key]);
      if (limited) return limited;

      const result = await options.identityService.changePassword({
        userId: request.user.sub,
        currentPassword: request.body.currentPassword,
        newPassword: request.body.newPassword,
      });

      if (result !== 'changed') {
        limiter.recordFailure(key, rules.changePassword);
        await audit({
          actorUserId: request.user.sub,
          action: 'auth.change_password.failure',
          ip: request.ip,
        });
        return httpError(reply, 401, 'Unauthorized', 'Current password is incorrect');
      }

      limiter.recordSuccess(key);
      await audit({
        actorUserId: request.user.sub,
        action: 'auth.change_password.success',
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Reply: MfaSetupResponse }>(
    '/mfa/setup',
    { preHandler: requireAuthentication },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      const result = await options.identityService.beginMfaSetup(request.user.sub);

      if (result === 'not_found') {
        return httpError(reply, 404, 'Not Found', 'Account not found');
      }

      if (result === 'already_enabled') {
        return httpError(reply, 409, 'Conflict', 'MFA is already enabled for this account');
      }

      return reply.send({
        secret: result.secret,
        otpauthUrl: buildOtpauthUrl(result.secret, result.accountLabel),
      });
    },
  );

  app.post<{ Body: MfaVerifyBody }>(
    '/mfa/verify',
    { schema: { body: mfaVerifyBodySchema } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      if (request.body.mfaToken) {
        let payload: MfaTokenPayload;
        try {
          const decoded = app.jwt.verify<MfaTokenPayload>(request.body.mfaToken);
          if (decoded.tokenType !== 'mfa') {
            throw new Error('Wrong token type');
          }
          payload = decoded;
        } catch {
          return httpError(reply, 401, 'Unauthorized', 'MFA challenge is invalid or expired');
        }

        const key = `mfa:${request.ip}:${payload.sub}`;
        const limited = rateLimited(reply, [key]);
        if (limited) return limited;

        const verification = await options.identityService.verifyMfaLogin(
          payload.sub,
          request.body.code,
        );

        if (verification !== 'verified') {
          limiter.recordFailure(key, rules.mfa);
          await audit({
            actorUserId: payload.sub,
            action: 'auth.mfa.failure',
            ip: request.ip,
          });
          return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
        }

        limiter.recordSuccess(key);
        const principal = await options.identityService.getPrincipalById(payload.sub);

        if (!principal) {
          return httpError(reply, 401, 'Unauthorized', 'Account is no longer active');
        }

        await audit({
          actorUserId: principal.user.id,
          action: 'auth.mfa.success',
          ip: request.ip,
        });
        await audit({
          actorUserId: principal.user.id,
          action: 'auth.login.success',
          ip: request.ip,
        });
        return reply.send(issueSession(principal));
      }

      const user = await getAccessTokenPayload(request);
      const key = `mfa:${request.ip}:${user.sub}`;
      const limited = rateLimited(reply, [key]);
      if (limited) return limited;

      const result = await options.identityService.confirmMfaSetup(user.sub, request.body.code);

      if (result === 'not_found') {
        return httpError(reply, 404, 'Not Found', 'Account not found');
      }

      if (result === 'not_pending') {
        return httpError(reply, 409, 'Conflict', 'No pending MFA setup for this account');
      }

      if (result === 'invalid_code') {
        limiter.recordFailure(key, rules.mfa);
        await audit({
          actorUserId: user.sub,
          action: 'auth.mfa.failure',
          ip: request.ip,
        });
        return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
      }

      limiter.recordSuccess(key);
      return reply.code(204).send();
    },
  );

  app.post<{ Body: MfaCodeBody }>(
    '/mfa/disable',
    {
      schema: { body: mfaCodeBodySchema },
      preHandler: requireAuthentication,
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      const user = request.user as AccessTokenPayload;

      if (hasPrivilegedRole(user.roles)) {
        return httpError(reply, 403, 'Forbidden', 'Privileged accounts must keep MFA enabled');
      }

      const key = `mfa:${request.ip}:${user.sub}`;
      const limited = rateLimited(reply, [key]);
      if (limited) return limited;

      const result = await options.identityService.disableMfa(user.sub, request.body.code);

      if (result === 'not_found') {
        return httpError(reply, 404, 'Not Found', 'Account not found');
      }

      if (result === 'not_enabled') {
        return httpError(reply, 409, 'Conflict', 'MFA is not enabled for this account');
      }

      if (result === 'invalid_code') {
        limiter.recordFailure(key, rules.mfa);
        await audit({
          actorUserId: user.sub,
          action: 'auth.mfa.failure',
          ip: request.ip,
        });
        return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
      }

      limiter.recordSuccess(key);
      return reply.code(204).send();
    },
  );
};
