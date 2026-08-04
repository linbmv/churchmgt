import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { VisitActor } from './types';

export function visitActorFromRequest(request: FastifyRequest): VisitActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    userId: request.user.sub,
    roles: request.user.roles,
  };
}

export function isVisitAdministrator(actor: VisitActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function canManageVisit(actor: VisitActor, createdBy: UUID): boolean {
  return isVisitAdministrator(actor) || actor.userId === createdBy;
}
