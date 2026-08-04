import fastifyJwt from '@fastify/jwt';
import { RelationshipType, Role, type FamilyViewDto, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { familiesRouter } from '../../src/modules/families/router';
import { familyHttpError } from '../../src/modules/families/service';
import type { FamilyService } from '../../src/modules/families/types';

const JWT_SECRET = 'family-view-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const SPOUSE_ID = '33333333-3333-4333-8333-333333333333';
const HOUSEHOLD_ID = '44444444-4444-4444-8444-444444444444';
const RELATIONSHIP_ID = '55555555-5555-4555-8555-555555555555';

const familyView: FamilyViewDto = {
  personId: PERSON_ID,
  household: {
    id: HOUSEHOLD_ID,
    name: '张家',
    address: '和平路 1 号',
    members: [
      { id: PERSON_ID, displayName: '张一', role: 'head' },
      { id: SPOUSE_ID, displayName: '张二', role: 'spouse' },
    ],
  },
  relationships: [
    {
      id: RELATIONSHIP_ID,
      subjectId: PERSON_ID,
      relatedId: SPOUSE_ID,
      type: RelationshipType.Spouse,
      relatedPerson: { id: SPOUSE_ID, displayName: '张二' },
    },
  ],
};

const familyService: FamilyService = {
  async getFamily(personId) {
    if (personId !== PERSON_ID) {
      throw familyHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }

    return familyView;
  },
  async createRelationship() {
    throw new Error('Not used');
  },
  async deleteRelationship() {
    throw new Error('Not used');
  },
  async getGraph() {
    throw new Error('Not used');
  },
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(familiesRouter, { familyService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role, personId: UUID = PERSON_ID): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('GET /contacts/:id/family', () => {
  it('returns relationship edges and the household aggregate', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/contacts/${PERSON_ID}/family`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(familyView);
  });

  it('returns 404 when the contact does not exist', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/contacts/66666666-6666-4666-8666-666666666666/family',
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PERSON_NOT_FOUND' });
  });
});
