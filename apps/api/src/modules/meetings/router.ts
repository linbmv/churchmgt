import {
  AttendanceMethod,
  MeetingType,
  Role,
  RosterMode,
  type CheckInRequestDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { requireRole } from '../../guards';
import { LazyDatabaseCheckInService, type CheckInService } from './checkin';
import {
  LazyDatabaseMeetingsService,
  type CreateMeetingInput,
  type MeetingActor,
  type MeetingListQuery,
  type MeetingsService,
  type UpdateMeetingInput,
} from './meetings';
import { LazyDatabaseQrTokenService, type QrTokenCodec, type QrTokenService } from './qr';
import {
  LazyDatabaseQuickRegistrationService,
  type QuickRegistrationInput,
  type QuickRegistrationService,
} from './quick-reg';
import type { CreateMeetingSeriesInput, UpdateMeetingSeriesInput } from './series';

export interface MeetingsRouterOptions {
  checkInService?: CheckInService;
  meetingsService?: MeetingsService;
  qrTokenService?: QrTokenService;
  quickRegistrationService?: QuickRegistrationService;
}

interface IdParams {
  id: UUID;
}

interface AttendanceHistoryQuery {
  months?: number;
}

const idParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;

const weeklyRecurrenceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['freq', 'day', 'time'],
  properties: {
    freq: { type: 'string', enum: ['weekly', 'biweekly'] },
    day: { type: 'integer', minimum: 0, maximum: 6 },
    time: { type: 'string', pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$' },
  },
} as const;

const monthlyRecurrenceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['freq', 'day', 'time'],
  properties: {
    freq: { type: 'string', enum: ['monthly'] },
    day: { type: 'integer', minimum: 1, maximum: 31 },
    time: { type: 'string', pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$' },
  },
} as const;

const recurrenceSchema = {
  oneOf: [weeklyRecurrenceSchema, monthlyRecurrenceSchema],
} as const;

const nullableLocationSchema = {
  anyOf: [{ type: 'string', maxLength: 500 }, { type: 'null' }],
} as const;

const targetGroupIdsSchema = {
  type: 'array',
  maxItems: 100,
  uniqueItems: true,
  items: { type: 'string', format: 'uuid' },
} as const;

const createSeriesBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'meetingType', 'recurrence'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    meetingType: { type: 'string', enum: Object.values(MeetingType) },
    recurrence: recurrenceSchema,
    location: nullableLocationSchema,
    targetGroupIds: targetGroupIdsSchema,
    active: { type: 'boolean' },
  },
} as const;

const updateSeriesBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    meetingType: { type: 'string', enum: Object.values(MeetingType) },
    recurrence: recurrenceSchema,
    location: nullableLocationSchema,
    targetGroupIds: targetGroupIdsSchema,
    active: { type: 'boolean' },
    syncFutureMeetings: { type: 'boolean' },
  },
} as const;

const nullableMeetingTextSchema = {
  anyOf: [{ type: 'string', maxLength: 5000 }, { type: 'null' }],
} as const;

const inviteeIdsSchema = {
  type: 'array',
  maxItems: 1000,
  uniqueItems: true,
  items: { type: 'string', format: 'uuid' },
} as const;

const meetingInputProperties = {
  meetingType: { type: 'string', enum: Object.values(MeetingType) },
  title: { type: 'string', minLength: 1, maxLength: 300 },
  scheduledAt: { type: 'string', format: 'date-time' },
  location: nullableLocationSchema,
  speaker: nullableMeetingTextSchema,
  scripture: nullableMeetingTextSchema,
  theme: nullableMeetingTextSchema,
  rosterMode: { type: 'string', enum: Object.values(RosterMode) },
  targetGroupIds: targetGroupIdsSchema,
  inviteeIds: inviteeIdsSchema,
} as const;

const createMeetingBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['meetingType', 'title', 'scheduledAt', 'rosterMode'],
  properties: meetingInputProperties,
} as const;

const updateMeetingBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    ...meetingInputProperties,
    status: {
      type: 'string',
      enum: ['planned', 'ongoing', 'done', 'cancelled'],
    },
  },
} as const;

const meetingListQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    type: { type: 'string', enum: Object.values(MeetingType) },
    group: { type: 'string', format: 'uuid' },
    speaker: { type: 'string', maxLength: 300 },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

const attendanceHistoryQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    months: { type: 'integer', minimum: 1, maximum: 60, default: 3 },
  },
} as const;

const checkInBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['person_id', 'method', 'idempotency_key'],
  properties: {
    person_id: { type: 'string', format: 'uuid' },
    method: { type: 'string', enum: Object.values(AttendanceMethod) },
    idempotency_key: { type: 'string', minLength: 1, maxLength: 200 },
  },
} as const;

const redeemQrTokenBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['token'],
  properties: {
    token: { type: 'string', minLength: 1, maxLength: 4096 },
  },
} as const;

const quickRegistrationBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['names'],
  properties: {
    names: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: { type: 'string', minLength: 1, maxLength: 160 },
    },
  },
} as const;

const allMeetingRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

function meetingActorFromRequest(request: FastifyRequest): MeetingActor {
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

export const meetingSeriesRouter: FastifyPluginAsync<MeetingsRouterOptions> = async (
  app,
  options,
) => {
  const ownedService = options.meetingsService ? null : new LazyDatabaseMeetingsService();
  const meetingsService = options.meetingsService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get('/', { preHandler: requireRole(...allMeetingRoles) }, async (request) =>
    meetingsService.listSeries(meetingActorFromRequest(request)),
  );

  app.post<{ Body: CreateMeetingSeriesInput }>(
    '/',
    {
      schema: { body: createSeriesBodySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await meetingsService.createSeries(meetingActorFromRequest(request), request.body)),
  );

  app.get<{ Params: IdParams }>(
    '/:id',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request) =>
      meetingsService.getSeries(meetingActorFromRequest(request), request.params.id),
  );

  app.patch<{ Body: UpdateMeetingSeriesInput; Params: IdParams }>(
    '/:id',
    {
      schema: { body: updateSeriesBodySchema, params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request) =>
      meetingsService.updateSeries(
        meetingActorFromRequest(request),
        request.params.id,
        request.body,
      ),
  );
};

export const contactAttendanceRouter: FastifyPluginAsync<MeetingsRouterOptions> = async (
  app,
  options,
) => {
  const ownedService = options.meetingsService ? null : new LazyDatabaseMeetingsService();
  const meetingsService = options.meetingsService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Params: IdParams; Querystring: AttendanceHistoryQuery }>(
    '/:id/attendance',
    {
      schema: { params: idParamsSchema, querystring: attendanceHistoryQuerySchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return meetingsService.getAttendanceHistory(
        meetingActorFromRequest(request),
        request.params.id,
        request.query.months ?? 3,
      );
    },
  );
};

export const meetingsRouter: FastifyPluginAsync<MeetingsRouterOptions> = async (app, options) => {
  const ownedService = options.meetingsService ? null : new LazyDatabaseMeetingsService();
  const meetingsService = options.meetingsService ?? ownedService!;
  const ownedCheckInService = options.checkInService ? null : new LazyDatabaseCheckInService();
  const checkInService = options.checkInService ?? ownedCheckInService!;
  const qrTokenCodec: QrTokenCodec = {
    sign: (payload) => app.jwt.sign(payload as never),
    verify: (token) => app.jwt.verify(token, { ignoreExpiration: true }) as unknown,
  };
  const ownedQrTokenService = options.qrTokenService
    ? null
    : new LazyDatabaseQrTokenService(qrTokenCodec);
  const qrTokenService = options.qrTokenService ?? ownedQrTokenService!;
  const ownedQuickRegistrationService = options.quickRegistrationService
    ? null
    : new LazyDatabaseQuickRegistrationService();
  const quickRegistrationService =
    options.quickRegistrationService ?? ownedQuickRegistrationService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }
  if (ownedCheckInService) {
    app.addHook('onClose', async () => ownedCheckInService.close());
  }
  if (ownedQrTokenService) {
    app.addHook('onClose', async () => ownedQrTokenService.close());
  }
  if (ownedQuickRegistrationService) {
    app.addHook('onClose', async () => ownedQuickRegistrationService.close());
  }

  app.get<{ Querystring: MeetingListQuery }>(
    '/',
    {
      schema: { querystring: meetingListQuerySchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request) =>
      meetingsService.listMeetings(meetingActorFromRequest(request), request.query),
  );

  app.post<{ Body: CreateMeetingInput }>(
    '/',
    {
      schema: { body: createMeetingBodySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await meetingsService.createMeeting(meetingActorFromRequest(request), request.body)),
  );

  app.get<{ Params: IdParams }>(
    '/:id/roster',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request) =>
      meetingsService.getRoster(meetingActorFromRequest(request), request.params.id),
  );

  app.post<{ Body: CheckInRequestDto; Params: IdParams }>(
    '/:id/checkin',
    {
      schema: { body: checkInBodySchema, params: idParamsSchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return checkInService.checkIn(
        meetingActorFromRequest(request),
        request.params.id,
        request.body,
        { auditIp: request.ip },
      );
    },
  );

  app.post<{ Body: { token: string } }>(
    '/checkin/qr',
    {
      schema: { body: redeemQrTokenBodySchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return qrTokenService.redeem(meetingActorFromRequest(request), request.body.token, {
        auditIp: request.ip,
      });
    },
  );

  app.post<{ Params: IdParams }>(
    '/:id/qr-token',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return qrTokenService.issue(meetingActorFromRequest(request), request.params.id);
    },
  );

  app.post<{ Body: QuickRegistrationInput; Params: IdParams }>(
    '/:id/quick-reg',
    {
      schema: { body: quickRegistrationBodySchema, params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(
          await quickRegistrationService.register(
            meetingActorFromRequest(request),
            request.params.id,
            request.body,
          ),
        );
    },
  );

  app.get<{ Params: IdParams }>(
    '/:id',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(...allMeetingRoles),
    },
    async (request) =>
      meetingsService.getMeeting(meetingActorFromRequest(request), request.params.id),
  );

  app.patch<{ Body: UpdateMeetingInput; Params: IdParams }>(
    '/:id',
    {
      schema: { body: updateMeetingBodySchema, params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request) =>
      meetingsService.updateMeeting(
        meetingActorFromRequest(request),
        request.params.id,
        request.body,
      ),
  );

  app.delete<{ Params: IdParams }>(
    '/:id',
    {
      schema: { params: idParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) => {
      await meetingsService.removeMeeting(meetingActorFromRequest(request), request.params.id);
      return reply.code(204).send();
    },
  );
};
