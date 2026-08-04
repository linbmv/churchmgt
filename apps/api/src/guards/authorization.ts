import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';

import { getAccessTokenPayload } from './authentication';

type ScopeIdResolver = (request: FastifyRequest) => UUID | null | Promise<UUID | null>;

function forbidden(message: string, code = 'FORBIDDEN'): Error {
  return Object.assign(new Error(message), { statusCode: 403, code });
}

export function requireRole(...allowedRoles: Role[]): preHandlerHookHandler {
  if (allowedRoles.length === 0) {
    throw new Error('requireRole needs at least one role');
  }

  return async (request) => {
    const user = await getAccessTokenPayload(request);

    if (user.mustChangePassword) {
      throw forbidden('Password change required', 'PASSWORD_CHANGE_REQUIRED');
    }

    if (!allowedRoles.some((role) => user.roles.includes(role))) {
      throw forbidden('Insufficient role');
    }
  };
}

export function requireScope(
  scopeType: string,
  scopeId: UUID | ScopeIdResolver,
): preHandlerHookHandler {
  return async (request) => {
    const user = await getAccessTokenPayload(request);

    if (user.mustChangePassword) {
      throw forbidden('Password change required', 'PASSWORD_CHANGE_REQUIRED');
    }

    if (user.roles.includes(Role.SuperAdmin) || user.roles.includes(Role.Admin)) {
      return;
    }

    const requiredScopeId = typeof scopeId === 'function' ? await scopeId(request) : scopeId;

    if (!requiredScopeId) {
      throw forbidden('Scope could not be resolved');
    }

    const hasScope = user.assignments.some(
      (assignment) => assignment.scopeType === scopeType && assignment.scopeId === requiredScopeId,
    );

    if (!hasScope) {
      throw forbidden('Insufficient scope');
    }
  };
}
