import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { followupRouter } from '../../src/modules/followup/router';
import type {
  FollowupActor,
  FollowupBoardDto,
  FollowupBoardQuery,
  FollowupService,
  OverdueFollowupListDto,
} from '../../src/modules/followup/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const JWT_SECRET = 'test-followup-board-secret-at-least-32-characters';

const board: FollowupBoardDto = {
  stages: [
    {
      stage: 'new_contact',
      count: 1,
      people: [
        {
          personId: PERSON_ID,
          displayName: '新朋友',
          stage: 'new_contact',
          dwellDays: 3,
          stageChangedAt: '2026-08-08T00:00:00.000Z',
          responsibleWorkers: [{ userId: USER_ID, displayName: '区负责' }],
          groupNames: ['第一小排'],
        },
      ],
    },
    { stage: 'contacted', count: 0, people: [] },
    { stage: 'attending', count: 0, people: [] },
    { stage: 'baptized', count: 0, people: [] },
    { stage: 'member', count: 0, people: [] },
    { stage: 'inactive', count: 0, people: [] },
  ],
  total: 1,
};
const overdueList: OverdueFollowupListDto = {
  items: [
    {
      personId: PERSON_ID,
      displayName: '新朋友',
      stage: 'new_contact',
      dwellDays: 12,
      stageChangedAt: '2026-07-30T00:00:00.000Z',
      responsibleWorkers: [],
      groupNames: [],
      thresholdDays: 7,
      overdueDays: 5,
    },
  ],
};
const boardMock = vi.fn<
  (actor: FollowupActor, query: FollowupBoardQuery) => Promise<FollowupBoardDto>
>(() => Promise.resolve(board));
const overdueMock = vi.fn<(actor: FollowupActor) => Promise<OverdueFollowupListDto>>(() =>
  Promise.resolve(overdueList),
);
const followupService: FollowupService = {
  board: boardMock,
  overdue: overdueMock,
  updateStage: () => Promise.reject(new Error('Not used')),
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(followupRouter, { prefix: '/followup', followupService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());
beforeEach(() => {
  boardMock.mockClear();
  overdueMock.mockClear();
});

function accessToken(roles: Role[] = [Role.Member]): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles,
    assignments: [],
    mustChangePassword: false,
  });
}

describe('GET /followup/board', () => {
  it('returns the kanban board for any authenticated role', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/followup/board',
      headers: { authorization: `Bearer ${accessToken()}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(board);
    expect(boardMock).toHaveBeenCalledWith(
      { userId: USER_ID, roles: [Role.Member], ip: expect.any(String) },
      {},
    );
  });

  it('forwards the groupId filter to the service', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/followup/board?groupId=${GROUP_ID}`,
      headers: { authorization: `Bearer ${accessToken([Role.GroupLeader])}` },
    });

    expect(response.statusCode).toBe(200);
    expect(boardMock).toHaveBeenCalledWith(expect.anything(), { groupId: GROUP_ID });
  });

  it('rejects a non-uuid groupId before calling the service', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/followup/board?groupId=not-a-uuid',
      headers: { authorization: `Bearer ${accessToken()}` },
    });

    expect(response.statusCode).toBe(400);
    expect(boardMock).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/followup/board' });

    expect(response.statusCode).toBe(401);
    expect(boardMock).not.toHaveBeenCalled();
  });
});

describe('GET /followup/overdue', () => {
  it('returns overdue people with threshold metadata', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/followup/overdue',
      headers: { authorization: `Bearer ${accessToken()}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(overdueList);
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/followup/overdue' });

    expect(response.statusCode).toBe(401);
    expect(overdueMock).not.toHaveBeenCalled();
  });
});
