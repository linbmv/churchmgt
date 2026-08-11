import { Role } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { FollowupActor } from './types';

export function followupActorFromRequest(request: FastifyRequest): FollowupActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    userId: request.user.sub,
    roles: request.user.roles,
    ip: request.ip,
  };
}

export function isFollowupAdministrator(actor: FollowupActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function canManageFollowupStage(actor: FollowupActor): boolean {
  return isFollowupAdministrator(actor) || actor.roles.includes(Role.GroupLeader);
}
