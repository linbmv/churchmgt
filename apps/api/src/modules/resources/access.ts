import { Role } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { ResourceActor } from './types';

export function resourceActorFromRequest(request: FastifyRequest): ResourceActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return { roles: request.user.roles };
}

export function canReadWorkerResources(actor: ResourceActor): boolean {
  return actor.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  );
}
