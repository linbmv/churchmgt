import { Role, type UUID } from '@pacams/shared';
import type { FastifyRequest } from 'fastify';

import type { ContactActor } from './types';

export function contactActorFromRequest(request: FastifyRequest): ContactActor {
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

export function isContactAdministrator(actor: ContactActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function isContactGroupLeader(actor: ContactActor): boolean {
  return actor.roles.includes(Role.GroupLeader);
}

export function leaderGroupIds(actor: ContactActor): UUID[] {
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

export function canCreateContact(actor: ContactActor, groupIds: readonly UUID[]): boolean {
  if (isContactAdministrator(actor)) {
    return true;
  }

  if (!isContactGroupLeader(actor) || groupIds.length === 0) {
    return false;
  }

  const allowedGroupIds = new Set(leaderGroupIds(actor));
  return groupIds.every((groupId) => allowedGroupIds.has(groupId));
}

export function canReadContact(
  actor: ContactActor,
  contactPersonId: UUID,
  contactGroupIds: readonly UUID[],
): boolean {
  if (isContactAdministrator(actor)) {
    return true;
  }

  if (isContactGroupLeader(actor)) {
    const allowedGroupIds = new Set(leaderGroupIds(actor));
    return contactGroupIds.some((groupId) => allowedGroupIds.has(groupId));
  }

  return actor.roles.includes(Role.Member) && actor.personId === contactPersonId;
}

export function canUpdateContact(actor: ContactActor, contactGroupIds: readonly UUID[]): boolean {
  if (isContactAdministrator(actor)) {
    return true;
  }

  if (!isContactGroupLeader(actor)) {
    return false;
  }

  const allowedGroupIds = new Set(leaderGroupIds(actor));
  return contactGroupIds.some((groupId) => allowedGroupIds.has(groupId));
}
