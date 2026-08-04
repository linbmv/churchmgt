import { MeetingType, Role, type UUID } from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { statsActorFromRequest } from './access';
import { LazyDatabaseStatsService } from './service';
import type { AttendanceStatsQuery, ConsecutiveAbsenceQuery, StatsService } from './types';

interface StatsRouterOptions {
  statsService?: StatsService;
}

interface PersonParams {
  id: UUID;
}

const statsRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader] as const;
const attendanceQueryProperties = {
  from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  type: { type: 'string', enum: Object.values(MeetingType) },
  group: { type: 'string', format: 'uuid' },
} as const;
const attendanceQuerySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to'],
  properties: attendanceQueryProperties,
} as const;
const consecutiveQuerySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to'],
  properties: {
    ...attendanceQueryProperties,
    minimum: { type: 'integer', minimum: 2, maximum: 100 },
  },
} as const;
const personParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
} as const;

export const statsRouter: FastifyPluginAsync<StatsRouterOptions> = async (app, options) => {
  const ownedService = options.statsService ? null : new LazyDatabaseStatsService();
  const statsService = options.statsService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: AttendanceStatsQuery }>(
    '/attendance/groups',
    {
      schema: { querystring: attendanceQuerySchema },
      preHandler: requireRole(...statsRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return statsService.groupComparison(statsActorFromRequest(request), request.query);
    },
  );

  app.get<{ Querystring: ConsecutiveAbsenceQuery }>(
    '/attendance/consecutive-absences',
    {
      schema: { querystring: consecutiveQuerySchema },
      preHandler: requireRole(...statsRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return statsService.consecutiveAbsences(statsActorFromRequest(request), request.query);
    },
  );

  app.get<{ Params: PersonParams; Querystring: AttendanceStatsQuery }>(
    '/attendance/people/:id',
    {
      schema: { params: personParamsSchema, querystring: attendanceQuerySchema },
      preHandler: requireRole(...statsRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return statsService.personalAttendance(
        statsActorFromRequest(request),
        request.params.id,
        request.query,
      );
    },
  );

  app.get<{ Querystring: AttendanceStatsQuery }>(
    '/attendance',
    {
      schema: { querystring: attendanceQuerySchema },
      preHandler: requireRole(...statsRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return statsService.attendanceTrend(statsActorFromRequest(request), request.query);
    },
  );
};
