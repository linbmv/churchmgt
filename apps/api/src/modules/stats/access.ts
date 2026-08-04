import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { StatsActor } from './types';

export function statsActorFromRequest(request: FastifyRequest): StatsActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    roles: request.user.roles,
    assignments: request.user.assignments,
  };
}

export function isStatsAdministrator(actor: StatsActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function statsLeaderGroupIds(actor: StatsActor): UUID[] {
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

export function resolveStatsGroupScope(actor: StatsActor, requestedGroup?: UUID): UUID[] | null {
  if (isStatsAdministrator(actor)) {
    return requestedGroup ? [requestedGroup] : null;
  }

  const allowed = statsLeaderGroupIds(actor);

  if (allowed.length === 0 || (requestedGroup && !allowed.includes(requestedGroup))) {
    throw Object.assign(new Error('Statistics are limited to assigned groups'), {
      code: 'STATS_GROUP_FORBIDDEN',
      statusCode: 403,
    });
  }

  return requestedGroup ? [requestedGroup] : allowed;
}
