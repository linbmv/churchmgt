import fastifyJwt from '@fastify/jwt';
import { Role, type CreatePrayerItemDto, type UpdatePrayerItemDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { prayerRouter } from '../../src/modules/prayer/router';
import type {
  PrayerActor,
  PrayerItemDto,
  PrayerService,
  PrayerUpdateDto,
} from '../../src/modules/prayer/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const UPDATE_ID = '44444444-4444-4444-8444-444444444444';
const JWT_SECRET = 'test-prayer-router-secret-at-least-32-characters';

const prayerUpdate: PrayerUpdateDto = {
  id: UPDATE_ID,
  prayerId: ITEM_ID,
  authorId: USER_ID,
  authorName: '同工甲',
  content: '已经和家人见面，继续代祷',
  createdAt: '2026-08-10T10:00:00.000Z',
};
const prayerItem: PrayerItemDto = {
  id: ITEM_ID,
  authorId: USER_ID,
  authorName: '同工甲',
  title: '为张弟兄的康复祷告',
  content: '手术顺利，求主保守恢复',
  visibility: 'workers',
  isAnswered: false,
  answeredAt: null,
  createdAt: '2026-08-09T08:00:00.000Z',
  updatedAt: '2026-08-10T10:00:00.000Z',
  updates: [prayerUpdate],
};

const list = vi.fn<PrayerService['list']>();
const create = vi.fn<PrayerService['create']>();
const update = vi.fn<PrayerService['update']>();
const markAnswered = vi.fn<PrayerService['markAnswered']>();
const remove = vi.fn<PrayerService['remove']>();
const addUpdate = vi.fn<PrayerService['addUpdate']>();
const prayerService: PrayerService = { list, create, update, markAnswered, remove, addUpdate };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(prayerRouter, { prefix: '/prayer', prayerService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());
beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue([prayerItem]);
  create.mockResolvedValue(prayerItem);
  update.mockResolvedValue(prayerItem);
  markAnswered.mockResolvedValue({ ...prayerItem, isAnswered: true });
  remove.mockResolvedValue(undefined);
  addUpdate.mockResolvedValue(prayerUpdate);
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

const authorization = (): Record<string, string> => ({
  authorization: `Bearer ${accessToken()}`,
});

describe('GET /prayer/items', () => {
  it('returns the visible prayer items for the actor', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/prayer/items',
      headers: authorization(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([prayerItem]);

    const [actor] = list.mock.calls[0] as [PrayerActor];
    expect(actor).toEqual({ userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] });
  });

  it('rejects unauthenticated requests', async () => {
    const response = await app.inject({ method: 'GET', url: '/prayer/items' });

    expect(response.statusCode).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });

  it('rejects refresh tokens', async () => {
    const token = app.jwt.sign({ sub: USER_ID, tokenType: 'refresh' });
    const response = await app.inject({
      method: 'GET',
      url: '/prayer/items',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });
});

describe('POST /prayer/items', () => {
  const input: CreatePrayerItemDto = {
    title: '为张弟兄的康复祷告',
    content: '手术顺利，求主保守恢复',
    visibility: 'workers',
  };

  it('creates a prayer item and returns 201', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/prayer/items',
      headers: authorization(),
      payload: input,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(prayerItem);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: USER_ID }), input);
  });

  it('accepts a minimal payload with only a title', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/prayer/items',
      headers: authorization(),
      payload: { title: '平安' },
    });

    expect(response.statusCode).toBe(201);
  });

  it('rejects a payload without a title', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/prayer/items',
      headers: authorization(),
      payload: { content: '缺少标题' },
    });

    expect(response.statusCode).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects an unknown visibility value', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/prayer/items',
      headers: authorization(),
      payload: { title: '平安', visibility: 'secret' },
    });

    expect(response.statusCode).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('PATCH /prayer/items/:id', () => {
  const input: UpdatePrayerItemDto = { title: '更新后的标题', isAnswered: true };

  it('updates a prayer item', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/prayer/items/${ITEM_ID}`,
      headers: authorization(),
      payload: input,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(prayerItem);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      ITEM_ID,
      input,
    );
  });

  it('rejects an empty patch body', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/prayer/items/${ITEM_ID}`,
      headers: authorization(),
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it('propagates a 403 from the service', async () => {
    update.mockRejectedValue(
      Object.assign(new Error('forbidden'), { statusCode: 403, code: 'PRAYER_MANAGE_FORBIDDEN' }),
    );
    const response = await app.inject({
      method: 'PATCH',
      url: `/prayer/items/${ITEM_ID}`,
      headers: authorization(),
      payload: input,
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('POST /prayer/items/:id/mark-answered', () => {
  it('marks a prayer item answered', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/prayer/items/${ITEM_ID}/mark-answered`,
      headers: authorization(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ...prayerItem, isAnswered: true });
    expect(markAnswered).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      ITEM_ID,
    );
  });

  it('propagates a 404 from the service', async () => {
    markAnswered.mockRejectedValue(
      Object.assign(new Error('not found'), { statusCode: 404, code: 'PRAYER_ITEM_NOT_FOUND' }),
    );
    const response = await app.inject({
      method: 'POST',
      url: `/prayer/items/${ITEM_ID}/mark-answered`,
      headers: authorization(),
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('DELETE /prayer/items/:id', () => {
  it('removes a prayer item and returns 204', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/prayer/items/${ITEM_ID}`,
      headers: authorization(),
    });

    expect(response.statusCode).toBe(204);
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ userId: USER_ID }), ITEM_ID);
  });

  it('rejects an invalid uuid parameter', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: '/prayer/items/not-a-uuid',
      headers: authorization(),
    });

    expect(response.statusCode).toBe(400);
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('POST /prayer/items/:id/updates', () => {
  it('adds a prayer update and returns 201', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/prayer/items/${ITEM_ID}/updates`,
      headers: authorization(),
      payload: { prayerId: ITEM_ID, content: prayerUpdate.content },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(prayerUpdate);
    expect(addUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      ITEM_ID,
      prayerUpdate.content,
    );
  });

  it('rejects a body prayerId that does not match the url', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/prayer/items/${ITEM_ID}/updates`,
      headers: authorization(),
      payload: { prayerId: USER_ID, content: '内容' },
    });

    expect(response.statusCode).toBe(400);
    expect(addUpdate).not.toHaveBeenCalled();
  });

  it('rejects an empty content', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/prayer/items/${ITEM_ID}/updates`,
      headers: authorization(),
      payload: { content: '' },
    });

    expect(response.statusCode).toBe(400);
    expect(addUpdate).not.toHaveBeenCalled();
  });
});
