import { Role, type LoginRequestDto, type LoginResponseDto } from '@pacams/shared';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';

import { getAccessTokenPayload, requireAuthentication } from '../../guards';
import { buildOtpauthUrl } from './totp';
import type {
  AccessTokenPayload,
  IdentityPrincipal,
  IdentityService,
  MfaTokenPayload,
  RefreshTokenPayload,
} from './types';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const MFA_TOKEN_TTL = '5m';
const PRIVILEGED_ROLES = new Set<Role>([Role.SuperAdmin, Role.Admin]);

interface IdentityRouterOptions {
  identityService: IdentityService;
  refreshSecret: string;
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
  function issueSession(principal: IdentityPrincipal): MfaLoginSession {
    const accessPayload: AccessTokenPayload = {
      sub: principal.user.id,
      tokenType: 'access',
      personId: principal.user.personId,
      roles: principal.user.roles,
      assignments: principal.assignments,
      mustChangePassword: principal.mustChangePassword,
    };
    const refreshPayload: RefreshTokenPayload = {
      sub: principal.user.id,
      tokenType: 'refresh',
    };
    const accessToken = app.jwt.sign(accessPayload, { expiresIn: '15m' });
    const refreshToken = app.jwt.sign(refreshPayload, {
      expiresIn: '7d',
      key: options.refreshSecret,
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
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

      const principal = await options.identityService.login(request.body);

      if (!principal) {
        return httpError(reply, 401, 'Unauthorized', 'Invalid phone or password');
      }

      if (principal.mfaEnabled) {
        const mfaPayload: MfaTokenPayload = {
          sub: principal.user.id,
          tokenType: 'mfa',
        };
        const mfaToken = app.jwt.sign(mfaPayload, { expiresIn: MFA_TOKEN_TTL });

        return reply.send({ mfaRequired: true, mfaToken });
      }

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

      const result = await options.identityService.changePassword({
        userId: request.user.sub,
        currentPassword: request.body.currentPassword,
        newPassword: request.body.newPassword,
      });

      if (result !== 'changed') {
        return httpError(reply, 401, 'Unauthorized', 'Current password is incorrect');
      }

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

        const verification = await options.identityService.verifyMfaLogin(
          payload.sub,
          request.body.code,
        );

        if (verification !== 'verified') {
          return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
        }

        const principal = await options.identityService.getPrincipalById(payload.sub);

        if (!principal) {
          return httpError(reply, 401, 'Unauthorized', 'Account is no longer active');
        }

        return reply.send(issueSession(principal));
      }

      const user = await getAccessTokenPayload(request);
      const result = await options.identityService.confirmMfaSetup(user.sub, request.body.code);

      if (result === 'not_found') {
        return httpError(reply, 404, 'Not Found', 'Account not found');
      }

      if (result === 'not_pending') {
        return httpError(reply, 409, 'Conflict', 'No pending MFA setup for this account');
      }

      if (result === 'invalid_code') {
        return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
      }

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

      const result = await options.identityService.disableMfa(user.sub, request.body.code);

      if (result === 'not_found') {
        return httpError(reply, 404, 'Not Found', 'Account not found');
      }

      if (result === 'not_enabled') {
        return httpError(reply, 409, 'Conflict', 'MFA is not enabled for this account');
      }

      if (result === 'invalid_code') {
        return httpError(reply, 401, 'Unauthorized', 'Invalid verification code');
      }

      return reply.code(204).send();
    },
  );
};
