import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { PrayerActor } from './types';

export function prayerActorFromRequest(request: FastifyRequest): PrayerActor {
  if (request.user.tokenType !== 'access') {
    throw Object.assign(new Error('Access token required'), { statusCode: 401 });
  }

  return {
    userId: request.user.sub,
    personId: request.user.personId,
    roles: request.user.roles,
  };
}

export function isPrayerAdministrator(actor: PrayerActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

/** Workers (同工) can read `workers`-visibility items: administrators and group leaders. */
export function isPrayerWorker(actor: PrayerActor): boolean {
  return isPrayerAdministrator(actor) || actor.roles.includes(Role.GroupLeader);
}

export function canManagePrayerItem(actor: PrayerActor, authorId: UUID | null): boolean {
  return isPrayerAdministrator(actor) || (authorId !== null && actor.userId === authorId);
}
