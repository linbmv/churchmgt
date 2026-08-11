import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { ScheduleActor } from './types';

export function scheduleActorFromRequest(request: FastifyRequest): ScheduleActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    userId: request.user.sub,
    personId: request.user.personId,
    roles: request.user.roles,
  };
}

export function isScheduleAdministrator(actor: ScheduleActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function canRequestSwap(actor: ScheduleActor, schedulePersonId: UUID | null): boolean {
  return (
    isScheduleAdministrator(actor) ||
    (schedulePersonId !== null && schedulePersonId === actor.personId)
  );
}

export function canResolveSwap(actor: ScheduleActor, targetId: UUID | null): boolean {
  return isScheduleAdministrator(actor) || (targetId !== null && targetId === actor.userId);
}
