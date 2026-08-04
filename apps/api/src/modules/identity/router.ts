import type { LoginRequestDto, LoginResponseDto } from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireAuthentication } from '../../guards';
import type { AccessTokenPayload, IdentityService, RefreshTokenPayload } from './types';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

interface IdentityRouterOptions {
  identityService: IdentityService;
  refreshSecret: string;
}

interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

type LoginResponse = LoginResponseDto & {
  mustChangePassword: boolean;
};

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

export const identityRouter: FastifyPluginAsync<IdentityRouterOptions> = async (app, options) => {
  app.post<{ Body: LoginRequestDto; Reply: LoginResponse }>(
    '/login',
    { schema: { body: loginBodySchema } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      const principal = await options.identityService.login(request.body);

      if (!principal) {
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Invalid phone or password',
          statusCode: 401,
        } as never);
      }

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

      return reply.send({
        accessToken,
        refreshToken,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: principal.user,
        mustChangePassword: principal.mustChangePassword,
      });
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
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Current password is incorrect',
          statusCode: 401,
        });
      }

      return reply.code(204).send();
    },
  );
};
