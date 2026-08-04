import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { NotifyActor } from './types';

export function notifyActorFromRequest(request: FastifyRequest): NotifyActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    userId: request.user.sub,
    personId: request.user.personId,
    roles: request.user.roles,
    assignments: request.user.assignments,
  };
}

export function isNotifyAdministrator(actor: NotifyActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function notifyLeaderGroupIds(actor: NotifyActor): UUID[] {
  return [
    ...new Set(
      actor.assignments.flatMap((assignment) =>
        assignment.role === Role.GroupLeader &&
        assignment.scopeType === 'group' &&
        assignment.scopeId
          ? [assignment.scopeId]
          : [],
      ),
    ),
  ];
}
