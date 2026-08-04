import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  RelationshipType,
  Role,
  type CreateRelationshipResponseDto,
  type FamilyGraphDto,
  type FamilyViewDto,
} from '@pacams/shared';
import type { InjectOptions } from 'fastify';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { familiesRouter } from '../../src/modules/families/router';
import type { DeleteRelationshipResponse, FamilyService } from '../../src/modules/families/types';

const JWT_SECRET = 'family-permission-matrix-secret-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_A = '22222222-2222-4222-8222-222222222222';
const PERSON_B = '33333333-3333-4333-8333-333333333333';
const FORWARD_ID = '44444444-4444-4444-8444-444444444444';
const REVERSE_ID = '55555555-5555-4555-8555-555555555555';

const familyView: FamilyViewDto = {
  personId: PERSON_A,
  household: null,
  relationships: [],
};

const created: CreateRelationshipResponseDto = {
  relationship: {
    id: FORWARD_ID,
    subjectId: PERSON_A,
    relatedId: PERSON_B,
    type: RelationshipType.Spouse,
  },
  reverseRelationship: {
    id: REVERSE_ID,
    subjectId: PERSON_B,
    relatedId: PERSON_A,
    type: RelationshipType.Spouse,
  },
  suggestions: [],
};

const removed: DeleteRelationshipResponse = {
  removedRelationships: [created.relationship, created.reverseRelationship],
};

const graph: FamilyGraphDto = {
  nodes: [
    {
      id: PERSON_A,
      displayName: 'Member',
      personType: PersonType.Member,
      status: 'active',
      householdId: null,
      householdRole: null,
    },
  ],
  edges: [],
};

const familyService: FamilyService = {
  async getFamily() {
    return familyView;
  },
  async createRelationship() {
    return created;
  },
  async deleteRelationship() {
    return removed;
  },
  async getGraph() {
    return graph;
  },
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(familiesRouter, { familyService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_A,
    roles: [role],
    assignments: [
      {
        role,
        scopeType: role === Role.GroupLeader ? 'group' : null,
        scopeId: role === Role.GroupLeader ? '66666666-6666-4666-8666-666666666666' : null,
      },
    ],
    mustChangePassword: false,
  });
}

const allAllowed: Record<Role, number> = {
  [Role.SuperAdmin]: 200,
  [Role.Admin]: 200,
  [Role.GroupLeader]: 200,
  [Role.Member]: 200,
};

function administratorsOnly(successStatus: number): Record<Role, number> {
  return {
    [Role.SuperAdmin]: successStatus,
    [Role.Admin]: successStatus,
    [Role.GroupLeader]: 403,
    [Role.Member]: 403,
  };
}

interface MatrixEndpoint {
  name: string;
  expected: Record<Role, number>;
  request: (token: string) => InjectOptions;
}

const endpoints: MatrixEndpoint[] = [
  {
    name: 'GET /contacts/:id/family',
    expected: allAllowed,
    request: (token) => ({
      method: 'GET',
      url: `/contacts/${PERSON_A}/family`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /relationships',
    expected: administratorsOnly(201),
    request: (token) => ({
      method: 'POST',
      url: '/relationships',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        subjectId: PERSON_A,
        relatedId: PERSON_B,
        type: RelationshipType.Spouse,
      },
    }),
  },
  {
    name: 'DELETE /relationships/:id',
    expected: administratorsOnly(200),
    request: (token) => ({
      method: 'DELETE',
      url: `/relationships/${FORWARD_ID}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { confirm: true },
    }),
  },
  {
    name: 'GET /families/graph',
    expected: allAllowed,
    request: (token) => ({
      method: 'GET',
      url: `/families/graph?person=${PERSON_A}`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
];

describe('families permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(accessToken(role)));

        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }
});
