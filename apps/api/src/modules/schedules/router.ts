import {
  Role,
  SCHEDULE_STATUSES,
  SERVICE_TYPES,
  type CreateScheduleDto,
  type CreateSwapRequestDto,
  type UUID,
  type UpdateNotificationPrefsDto,
  type UpdateScheduleDto,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { scheduleActorFromRequest } from './access';
import {
  LazyDatabaseNotificationPreferencesService,
  LazyDatabaseSchedulesService,
} from './service';
import type {
  CopyPreviousWeekRequest,
  NotificationPreferencesService,
  ResolveSwapRequest,
  ScheduleListQuery,
  ScheduleRangeQuery,
  SchedulesService,
  SwapRequestListQuery,
} from './types';

export interface SchedulesRouterOptions {
  schedulesService?: SchedulesService;
}

export interface NotificationPreferencesRouterOptions {
  preferencesService?: NotificationPreferencesService;
}

interface IdParams {
  id: UUID;
}

const isoDateSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } as const;
const rangeQuerySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to'],
  properties: {
    from: isoDateSchema,
    to: isoDateSchema,
  },
} as const;
const listQuerySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to'],
  properties: {
    from: isoDateSchema,
    to: isoDateSchema,
    serviceType: { type: 'string', enum: [...SERVICE_TYPES] },
  },
} as const;
const idParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;
const createScheduleBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['date', 'serviceType', 'position'],
  properties: {
    date: isoDateSchema,
    serviceType: { type: 'string', enum: [...SERVICE_TYPES] },
    position: { type: 'string', minLength: 1, maxLength: 160 },
    personId: { type: 'string', format: 'uuid' },
    notes: { type: 'string', maxLength: 5000 },
  },
} as const;
const updateScheduleBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    personId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    status: { type: 'string', enum: [...SCHEDULE_STATUSES] },
    notes: { type: 'string', maxLength: 5000 },
  },
} as const;
const copyPreviousWeekBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['weekStart'],
  properties: {
    weekStart: isoDateSchema,
  },
} as const;
const swapListQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['pending', 'approved', 'rejected'] },
  },
} as const;
const createSwapBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['scheduleId'],
  properties: {
    scheduleId: { type: 'string', format: 'uuid' },
    targetId: { type: 'string', format: 'uuid' },
    reason: { type: 'string', maxLength: 5000 },
  },
} as const;
const resolveSwapBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: {
    status: { type: 'string', enum: ['approved', 'rejected'] },
  },
} as const;
const updatePreferencesBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    emailEnabled: { type: 'boolean' },
    scheduleReminderDays: { type: 'integer', minimum: 0, maximum: 30 },
  },
} as const;
const allScheduleRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;
const scheduleManagerRoles = [Role.SuperAdmin, Role.Admin] as const;

export const schedulesRouter: FastifyPluginAsync<SchedulesRouterOptions> = async (app, options) => {
  const ownedService = options.schedulesService ? null : new LazyDatabaseSchedulesService();
  const schedulesService = options.schedulesService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: ScheduleListQuery }>(
    '/',
    {
      schema: { querystring: listQuerySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.list(scheduleActorFromRequest(request), request.query);
    },
  );

  app.get<{ Querystring: ScheduleRangeQuery }>(
    '/mine',
    {
      schema: { querystring: rangeQuerySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.listMine(scheduleActorFromRequest(request), request.query);
    },
  );

  app.get<{ Querystring: ScheduleRangeQuery }>(
    '/vacancies',
    {
      schema: { querystring: rangeQuerySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.listVacancies(scheduleActorFromRequest(request), request.query);
    },
  );

  app.post<{ Body: CreateScheduleDto }>(
    '/',
    {
      schema: { body: createScheduleBodySchema },
      preHandler: requireRole(...scheduleManagerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(await schedulesService.create(scheduleActorFromRequest(request), request.body));
    },
  );

  app.patch<{ Body: UpdateScheduleDto; Params: IdParams }>(
    '/:id',
    {
      schema: { body: updateScheduleBodySchema, params: idParamsSchema },
      preHandler: requireRole(...scheduleManagerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.update(
        scheduleActorFromRequest(request),
        request.params.id,
        request.body,
      );
    },
  );

  app.delete<{ Params: IdParams }>(
    '/:id',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(...scheduleManagerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await schedulesService.remove(scheduleActorFromRequest(request), request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{ Body: CopyPreviousWeekRequest }>(
    '/copy-previous-week',
    {
      schema: { body: copyPreviousWeekBodySchema },
      preHandler: requireRole(...scheduleManagerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.copyPreviousWeek(
        scheduleActorFromRequest(request),
        request.body.weekStart,
      );
    },
  );

  app.get<{ Querystring: SwapRequestListQuery }>(
    '/swap-requests',
    {
      schema: { querystring: swapListQuerySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.listSwapRequests(scheduleActorFromRequest(request), request.query);
    },
  );

  app.post<{ Body: CreateSwapRequestDto }>(
    '/swap-requests',
    {
      schema: { body: createSwapBodySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(
          await schedulesService.createSwapRequest(scheduleActorFromRequest(request), request.body),
        );
    },
  );

  app.patch<{ Body: ResolveSwapRequest; Params: IdParams }>(
    '/swap-requests/:id',
    {
      schema: { body: resolveSwapBodySchema, params: idParamsSchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return schedulesService.resolveSwapRequest(
        scheduleActorFromRequest(request),
        request.params.id,
        request.body,
      );
    },
  );
};

export const notificationPreferencesRouter: FastifyPluginAsync<
  NotificationPreferencesRouterOptions
> = async (app, options) => {
  const ownedService = options.preferencesService
    ? null
    : new LazyDatabaseNotificationPreferencesService();
  const preferencesService = options.preferencesService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get(
    '/preferences',
    { preHandler: requireRole(...allScheduleRoles) },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return preferencesService.get(scheduleActorFromRequest(request));
    },
  );

  app.patch<{ Body: UpdateNotificationPrefsDto }>(
    '/preferences',
    {
      schema: { body: updatePreferencesBodySchema },
      preHandler: requireRole(...allScheduleRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return preferencesService.update(scheduleActorFromRequest(request), request.body);
    },
  );
};
