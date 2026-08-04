import fastifyJwt from '@fastify/jwt';
import {
  ResourceLinkKind,
  ResourceType,
  Role,
  type ResourceCardDto,
  type UUID,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { canReadWorkerResources } from '../../src/modules/resources/access';
import { resourcesRouter } from '../../src/modules/resources/router';
import type { ResourcesService } from '../../src/modules/resources/types';

const JWT_SECRET = 'resource-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const RESOURCE_ID = '44444444-4444-4444-8444-444444444444';
const LINK_ID = '55555555-5555-4555-8555-555555555555';
const MEETING_ID = '66666666-6666-4666-8666-666666666666';

const card: ResourceCardDto = {
  id: RESOURCE_ID,
  title: 'Faithful Service',
  resourceType: ResourceType.Sermon,
  speakerAuthor: 'Speaker One',
  resourceDate: '2026-08-03',
  scripture: 'John 3:16',
  summary: null,
  tags: ['faith'],
  visibility: 'all',
  meetingId: MEETING_ID,
  links: [
    {
      id: LINK_ID,
      resourceId: RESOURCE_ID,
      kind: ResourceLinkKind.Audio,
      url: 'custom+media://library/sermon-1',
      label: 'Audio',
      brokenReportedAt: null,
    },
  ],
};

const list = vi.fn(async () => ({
  items: [card],
  pagination: { page: 2, pageSize: 10, total: 1, totalPages: 1 },
}));
const create = vi.fn(async () => card);
const get = vi.fn(async () => card);
const update = vi.fn(async () => card);
const remove = vi.fn(async () => undefined);
const reportBroken = vi.fn(async () => ({
  resourceId: RESOURCE_ID,
  linkId: LINK_ID,
  brokenReportedAt: '2026-08-04T10:00:00.000Z',
}));
const listBrokenReports = vi.fn(async () => [
  {
    ...card.links[0]!,
    resourceTitle: card.title,
    brokenReportedAt: '2026-08-04T10:00:00.000Z',
  },
]);
const resourcesService: ResourcesService = {
  list,
  create,
  get,
  update,
  remove,
  reportBroken,
  listBrokenReports,
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(resourcesRouter, { prefix: '/resources', resourcesService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function token(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [
      {
        role,
        scopeType: role === Role.GroupLeader ? 'group' : null,
        scopeId: role === Role.GroupLeader ? GROUP_ID : null,
      },
    ],
    mustChangePassword: false,
  });
}

function authorization(role: Role): { authorization: string } {
  return { authorization: `Bearer ${token(role)}` };
}

describe('resource reads', () => {
  it.each(Object.values(Role))('allows %s to list resources with filters', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: `/resources?type=sermon&speaker=Speaker&scripture=John&tag=faith&from=2026-08-01&to=2026-08-04&meeting=${MEETING_ID}&page=2&pageSize=10`,
      headers: authorization(role),
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().items).toEqual([card]);
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ roles: [role] }), {
      type: 'sermon',
      speaker: 'Speaker',
      scripture: 'John',
      tag: 'faith',
      from: '2026-08-01',
      to: '2026-08-04',
      meeting: MEETING_ID,
      page: 2,
      pageSize: 10,
    });
  });

  it('allows workers, but not ordinary members, to read worker-only cards', () => {
    expect(canReadWorkerResources({ roles: [Role.GroupLeader] })).toBe(true);
    expect(canReadWorkerResources({ roles: [Role.Member] })).toBe(false);
  });

  it('rejects unauthenticated reads', async () => {
    const response = await app.inject({ method: 'GET', url: `/resources/${RESOURCE_ID}` });

    expect(response.statusCode).toBe(401);
  });
});

describe('resource writes', () => {
  it.each([Role.SuperAdmin, Role.Admin])('allows %s to create a multi-link card', async (role) => {
    const payload = {
      title: card.title,
      resourceType: ResourceType.Sermon,
      meetingId: MEETING_ID,
      visibility: 'workers',
      links: [
        {
          kind: ResourceLinkKind.Audio,
          url: 'custom+media://library/sermon-1',
          label: 'Audio',
        },
        {
          kind: ResourceLinkKind.Transcript,
          url: 'https://files.example.test/sermon-1',
        },
      ],
    } as const;
    const response = await app.inject({
      method: 'POST',
      url: '/resources',
      headers: authorization(role),
      payload,
    });

    expect(response.statusCode).toBe(201);
    expect(create).toHaveBeenLastCalledWith(payload);
  });

  it.each([Role.GroupLeader, Role.Member])('rejects writes by %s', async (role) => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/resources/${RESOURCE_ID}`,
      headers: authorization(role),
    });

    expect(response.statusCode).toBe(403);
  });

  it('replaces links through the resource update', async () => {
    const links = [
      {
        id: LINK_ID as UUID,
        kind: ResourceLinkKind.Video,
        url: 'https://video.example.test/watch/1',
        label: null,
      },
    ];
    const response = await app.inject({
      method: 'PATCH',
      url: `/resources/${RESOURCE_ID}`,
      headers: authorization(Role.Admin),
      payload: { links },
    });

    expect(response.statusCode).toBe(200);
    expect(update).toHaveBeenLastCalledWith(RESOURCE_ID, { links });
  });
});

describe('broken resource links', () => {
  it.each(Object.values(Role))('allows %s to report a visible broken link', async (role) => {
    const response = await app.inject({
      method: 'POST',
      url: `/resources/links/${LINK_ID}/report-broken`,
      headers: authorization(role),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ resourceId: RESOURCE_ID, linkId: LINK_ID });
    expect(reportBroken).toHaveBeenLastCalledWith(
      expect.objectContaining({ roles: [role] }),
      LINK_ID,
    );
  });

  it('only lets administrators list broken reports', async () => {
    const allowed = await app.inject({
      method: 'GET',
      url: '/resources/links/broken',
      headers: authorization(Role.Admin),
    });
    const denied = await app.inject({
      method: 'GET',
      url: '/resources/links/broken',
      headers: authorization(Role.GroupLeader),
    });

    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()[0]).toMatchObject({ id: LINK_ID, resourceTitle: card.title });
    expect(denied.statusCode).toBe(403);
  });
});
