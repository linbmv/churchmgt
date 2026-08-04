import fastifyJwt from '@fastify/jwt';
import { MeetingType, PersonType, Role, RosterMode, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  canManageTargetGroups,
  type MeetingActor,
  type MeetingsService,
  validateRosterInput,
} from '../../src/modules/meetings/meetings';
import {
  contactAttendanceRouter,
  meetingSeriesRouter,
  meetingsRouter,
} from '../../src/modules/meetings/router';
import {
  generateMeetingDates,
  normalizeRecurrence,
  type MeetingSeriesRecord,
} from '../../src/modules/meetings/series';

const JWT_SECRET = 'meetings-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_GROUP_ID = '44444444-4444-4444-8444-444444444444';
const SERIES_ID = '55555555-5555-4555-8555-555555555555';
const MEETING_ID = '66666666-6666-4666-8666-666666666666';

const series: MeetingSeriesRecord = {
  id: SERIES_ID,
  name: 'Sunday Meeting',
  meetingType: MeetingType.Sunday,
  recurrence: { freq: 'weekly', day: 0, time: '09:30' },
  location: 'Main Hall',
  targetGroupIds: [],
  active: true,
};

const meeting = {
  id: MEETING_ID,
  seriesId: null,
  meetingType: MeetingType.Sunday,
  title: 'Sunday Meeting',
  scheduledAt: '2026-08-09T09:30:00.000Z',
  location: 'Main Hall',
  speaker: 'Speaker Li',
  scripture: null,
  theme: null,
  rosterMode: RosterMode.All,
  status: 'planned' as const,
};

const listSeries = vi.fn<MeetingsService['listSeries']>(async () => [series]);
const getSeries = vi.fn<MeetingsService['getSeries']>(async () => series);
const createSeries = vi.fn<MeetingsService['createSeries']>(async () => ({
  series,
  meetings: [meeting],
}));
const updateSeries = vi.fn<MeetingsService['updateSeries']>(async () => ({
  series,
  meetings: [meeting],
}));
const getMeeting = vi.fn<MeetingsService['getMeeting']>(async () => meeting);
const createMeeting = vi.fn<MeetingsService['createMeeting']>(async (_actor, input) => ({
  ...meeting,
  meetingType: input.meetingType,
  title: input.title,
  scheduledAt: input.scheduledAt,
  location: input.location ?? null,
  speaker: input.speaker ?? null,
  scripture: input.scripture ?? null,
  theme: input.theme ?? null,
  rosterMode: input.rosterMode,
}));
const updateMeeting = vi.fn<MeetingsService['updateMeeting']>(async (_actor, _id, input) => ({
  ...meeting,
  ...input,
}));
const removeMeeting = vi.fn<MeetingsService['removeMeeting']>(async () => undefined);
const listMeetings = vi.fn<MeetingsService['listMeetings']>(async () => ({
  items: [{ ...meeting, rosterCount: 12, presentCount: 9 }],
  pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
}));
const getRoster = vi.fn<MeetingsService['getRoster']>(async () => ({
  meeting,
  rows: [
    {
      personId: PERSON_ID,
      displayName: 'Member One',
      personType: PersonType.Member,
      groupIds: [GROUP_ID],
      source: 'group',
      attendanceId: null,
      attendanceStatus: null,
      attendanceMethod: null,
      checkedInAt: null,
      recordedBy: null,
      onBehalfOf: null,
    },
  ],
}));
const getAttendanceHistory = vi.fn<MeetingsService['getAttendanceHistory']>(
  async (_actor, personId, months) => ({
    personId,
    months,
    from: '2026-05-04T00:00:00.000Z',
    to: '2026-08-04T00:00:00.000Z',
    items: [],
    summary: { total: 0, present: 0, absent: 0, leave: 0, attendanceRate: 0 },
  }),
);

const meetingsService: MeetingsService = {
  listSeries,
  getSeries,
  createSeries,
  updateSeries,
  getMeeting,
  createMeeting,
  updateMeeting,
  removeMeeting,
  listMeetings,
  getRoster,
  getAttendanceHistory,
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(meetingSeriesRouter, { prefix: '/meeting-series', meetingsService });
void app.register(meetingsRouter, { prefix: '/meetings', meetingsService });
void app.register(contactAttendanceRouter, { prefix: '/contacts', meetingsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function actor(role: Role, scopeId: UUID | null = null): MeetingActor {
  return {
    userId: USER_ID,
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: scopeId ? 'group' : null, scopeId }],
  };
}

function token(role: Role, scopeId: UUID | null = null): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: scopeId ? 'group' : null, scopeId }],
    mustChangePassword: false,
  });
}

function authorization(role: Role, scopeId: UUID | null = null): Record<string, string> {
  return { authorization: `Bearer ${token(role, scopeId)}` };
}

describe('meeting series recurrence', () => {
  const from = new Date('2026-08-03T00:00:00.000Z');

  it('generates eight weekly occurrences in the next eight weeks', () => {
    const dates = generateMeetingDates({ freq: 'weekly', day: 0, time: '09:30' }, from);

    expect(dates).toHaveLength(8);
    expect(dates[0]?.toISOString()).toBe('2026-08-09T09:30:00.000Z');
    expect(dates[7]?.toISOString()).toBe('2026-09-27T09:30:00.000Z');
  });

  it('stores biweekly recurrence as weekly interval two', () => {
    expect(normalizeRecurrence({ freq: 'biweekly', day: 0, time: '09:30' })).toEqual({
      freq: 'weekly',
      interval: 2,
      day: 0,
      time: '09:30',
    });
    expect(generateMeetingDates({ freq: 'biweekly', day: 0, time: '09:30' }, from)).toHaveLength(4);
  });

  it('generates valid monthly dates inside the eight-week window', () => {
    expect(
      generateMeetingDates({ freq: 'monthly', day: 15, time: '19:00' }, from).map((date) =>
        date.toISOString(),
      ),
    ).toEqual(['2026-08-15T19:00:00.000Z', '2026-09-15T19:00:00.000Z']);
  });
});

describe('meeting rules and permissions', () => {
  it('requires gospel meetings to use invite-list or open roster mode', () => {
    expect(() =>
      validateRosterInput(MeetingType.Gospel, RosterMode.Groups, [GROUP_ID], []),
    ).toThrow('Gospel meetings require invite_list or open roster mode');
    expect(() => validateRosterInput(MeetingType.Gospel, RosterMode.InviteList, [], [])).toThrow(
      'Invite-list meetings require at least one invitee',
    );
  });

  it('limits a group leader to all of their assigned target groups', () => {
    expect(canManageTargetGroups(actor(Role.Admin), [])).toBe(true);
    expect(canManageTargetGroups(actor(Role.GroupLeader, GROUP_ID), [GROUP_ID])).toBe(true);
    expect(
      canManageTargetGroups(actor(Role.GroupLeader, GROUP_ID), [GROUP_ID, OTHER_GROUP_ID]),
    ).toBe(false);
  });
});

describe('meeting series routes', () => {
  it('creates a series and accepts biweekly recurrence', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/meeting-series',
      headers: authorization(Role.Admin),
      payload: {
        name: 'Prayer Meeting',
        meetingType: MeetingType.Prayer,
        recurrence: { freq: 'biweekly', day: 3, time: '19:30' },
      },
    });

    expect(response.statusCode).toBe(201);
    expect(createSeries).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      expect.objectContaining({ recurrence: { freq: 'biweekly', day: 3, time: '19:30' } }),
    );
  });

  it('syncs future meetings when patching a series', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/meeting-series/${SERIES_ID}`,
      headers: authorization(Role.GroupLeader, GROUP_ID),
      payload: { location: 'New Hall', syncFutureMeetings: true },
    });

    expect(response.statusCode).toBe(200);
    expect(updateSeries).toHaveBeenCalledWith(
      expect.anything(),
      SERIES_ID,
      expect.objectContaining({ syncFutureMeetings: true }),
    );
  });
});

describe('meeting routes', () => {
  it('creates an invite-list gospel meeting with invitees', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/meetings',
      headers: authorization(Role.Admin),
      payload: {
        meetingType: MeetingType.Gospel,
        title: 'Gospel Meeting',
        scheduledAt: '2026-08-10T10:00:00.000Z',
        rosterMode: RosterMode.InviteList,
        inviteeIds: [PERSON_ID],
      },
    });

    expect(response.statusCode).toBe(201);
    expect(createMeeting).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ rosterMode: RosterMode.InviteList, inviteeIds: [PERSON_ID] }),
    );
  });

  it('passes history filters and pagination to the service', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/meetings?from=2026-08-01&to=2026-08-31&type=sunday&group=${GROUP_ID}&speaker=Li&page=2&pageSize=10`,
      headers: authorization(Role.Member),
    });

    expect(response.statusCode).toBe(200);
    expect(listMeetings).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: '2026-08-01',
        to: '2026-08-31',
        type: MeetingType.Sunday,
        group: GROUP_ID,
        speaker: 'Li',
        page: 2,
        pageSize: 10,
      }),
    );
  });

  it('returns roster rows with aggregated attendance state', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/meetings/${MEETING_ID}/roster`,
      headers: authorization(Role.GroupLeader, GROUP_ID),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().rows[0]).toMatchObject({
      personId: PERSON_ID,
      attendanceStatus: null,
    });
  });

  it('defaults personal attendance history to three months', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/contacts/${PERSON_ID}/attendance`,
      headers: authorization(Role.Member),
    });

    expect(response.statusCode).toBe(200);
    expect(getAttendanceHistory).toHaveBeenCalledWith(expect.anything(), PERSON_ID, 3);
  });
});

describe('meeting route permission matrix', () => {
  it('allows members to read public meeting listings', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/meetings',
      headers: authorization(Role.Member),
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects meeting writes and roster access by members', async () => {
    const createResponse = await app.inject({
      method: 'POST',
      url: '/meetings',
      headers: authorization(Role.Member),
      payload: {
        meetingType: MeetingType.Special,
        title: 'Special Meeting',
        scheduledAt: '2026-08-10T10:00:00.000Z',
        rosterMode: RosterMode.All,
      },
    });
    const rosterResponse = await app.inject({
      method: 'GET',
      url: `/meetings/${MEETING_ID}/roster`,
      headers: authorization(Role.Member),
    });

    expect(createResponse.statusCode).toBe(403);
    expect(rosterResponse.statusCode).toBe(403);
  });

  it('allows administrators and scoped group leaders to mutate meetings', async () => {
    const adminResponse = await app.inject({
      method: 'PATCH',
      url: `/meetings/${MEETING_ID}`,
      headers: authorization(Role.Admin),
      payload: { title: 'Updated Meeting' },
    });
    const leaderResponse = await app.inject({
      method: 'DELETE',
      url: `/meetings/${MEETING_ID}`,
      headers: authorization(Role.GroupLeader, GROUP_ID),
    });

    expect(adminResponse.statusCode).toBe(200);
    expect(leaderResponse.statusCode).toBe(204);
  });
});
