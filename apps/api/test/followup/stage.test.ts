import fastifyJwt from '@fastify/jwt';
import { Role, type FollowupStage, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { followupRouter } from '../../src/modules/followup/router';
import type { FollowupActor, FollowupService } from '../../src/modules/followup/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const JWT_SECRET = 'test-followup-stage-secret-at-least-32-characters';

const updateStage = vi.fn<
  (actor: FollowupActor, personId: UUID, stage: FollowupStage) => Promise<void>
>(() => Promise.resolve());
const followupService: FollowupService = {
  board: () => Promise.reject(new Error('Not used')),
  overdue: () => Promise.reject(new Error('Not used')),
  updateStage,
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(followupRouter, { prefix: '/followup', followupService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());
beforeEach(() => updateStage.mockClear());

function accessToken(roles: Role[]): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles,
    assignments: [],
    mustChangePassword: false,
  });
}

describe('PATCH /followup/:personId/stage', () => {
  it.each([[Role.SuperAdmin], [Role.Admin], [Role.GroupLeader]])(
    'moves a person to a new stage as %s',
    async (role) => {
      const response = await app.inject({
        method: 'PATCH',
        url: `/followup/${PERSON_ID}/stage`,
        headers: { authorization: `Bearer ${accessToken([role])}` },
        payload: { stage: 'contacted' },
      });

      expect(response.statusCode).toBe(204);
      expect(updateStage).toHaveBeenCalledWith(
        { userId: USER_ID, roles: [role], ip: expect.any(String) },
        PERSON_ID,
        'contacted',
      );
    },
  );

  it('forbids regular members from changing stages', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/followup/${PERSON_ID}/stage`,
      headers: { authorization: `Bearer ${accessToken([Role.Member])}` },
      payload: { stage: 'contacted' },
    });

    expect(response.statusCode).toBe(403);
    expect(updateStage).not.toHaveBeenCalled();
  });

  it('rejects an unknown stage before calling the service', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/followup/${PERSON_ID}/stage`,
      headers: { authorization: `Bearer ${accessToken([Role.Admin])}` },
      payload: { stage: 'graduated' },
    });

    expect(response.statusCode).toBe(400);
    expect(updateStage).not.toHaveBeenCalled();
  });

  it('rejects a non-uuid person id', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/followup/not-a-uuid/stage',
      headers: { authorization: `Bearer ${accessToken([Role.Admin])}` },
      payload: { stage: 'contacted' },
    });

    expect(response.statusCode).toBe(400);
    expect(updateStage).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/followup/${PERSON_ID}/stage`,
      payload: { stage: 'contacted' },
    });

    expect(response.statusCode).toBe(401);
    expect(updateStage).not.toHaveBeenCalled();
  });

  it('surfaces service errors such as person not found', async () => {
    updateStage.mockRejectedValueOnce(
      Object.assign(new Error('Person not found'), {
        statusCode: 404,
        code: 'FOLLOWUP_PERSON_NOT_FOUND',
      }),
    );

    const response = await app.inject({
      method: 'PATCH',
      url: `/followup/${PERSON_ID}/stage`,
      headers: { authorization: `Bearer ${accessToken([Role.Admin])}` },
      payload: { stage: 'member' },
    });

    expect(response.statusCode).toBe(404);
  });
});
