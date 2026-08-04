import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  RelationshipType,
  Role,
  type FamilyGraphDto,
  type FamilyViewDto,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { familiesRouter } from '../../src/modules/families/router';
import { buildFamilyGraph, wouldCreateParentCycle } from '../../src/modules/families/service';
import type { FamilyService } from '../../src/modules/families/types';

const JWT_SECRET = 'family-graph-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_A = '22222222-2222-4222-8222-222222222222';
const PERSON_B = '33333333-3333-4333-8333-333333333333';
const PERSON_C = '44444444-4444-4444-8444-444444444444';
const PERSON_D = '55555555-5555-4555-8555-555555555555';
const HOUSEHOLD_ID = '66666666-6666-4666-8666-666666666666';
const SPOUSE_FORWARD_ID = '77777777-7777-4777-8777-777777777777';
const SPOUSE_REVERSE_ID = '88888888-8888-4888-8888-888888888888';
const PARENT_ID = '99999999-9999-4999-8999-999999999999';
const CHILD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const peopleRows = [
  { id: PERSON_A, displayName: 'Alpha', personType: PersonType.Member, status: 'active' },
  { id: PERSON_B, displayName: 'Beta', personType: PersonType.Member, status: 'active' },
  { id: PERSON_C, displayName: 'Child', personType: PersonType.Member, status: 'active' },
  { id: PERSON_D, displayName: 'Detached', personType: PersonType.Member, status: 'active' },
];

const relationshipRows = [
  {
    id: SPOUSE_FORWARD_ID,
    subjectId: PERSON_A,
    relatedId: PERSON_B,
    type: RelationshipType.Spouse,
  },
  {
    id: SPOUSE_REVERSE_ID,
    subjectId: PERSON_B,
    relatedId: PERSON_A,
    type: RelationshipType.Spouse,
  },
  {
    id: CHILD_ID,
    subjectId: PERSON_C,
    relatedId: PERSON_A,
    type: RelationshipType.Child,
  },
  {
    id: PARENT_ID,
    subjectId: PERSON_A,
    relatedId: PERSON_C,
    type: RelationshipType.Parent,
  },
];

const graph = buildFamilyGraph(PERSON_A, peopleRows, relationshipRows, [
  { householdId: HOUSEHOLD_ID, personId: PERSON_A, role: 'head' },
  { householdId: HOUSEHOLD_ID, personId: PERSON_B, role: 'spouse' },
  { householdId: HOUSEHOLD_ID, personId: PERSON_C, role: 'child' },
]);

const emptyFamily: FamilyViewDto = {
  personId: PERSON_A,
  household: null,
  relationships: [],
};

const routeService: FamilyService = {
  async getFamily() {
    return emptyFamily;
  },
  async createRelationship() {
    throw new Error('Not used');
  },
  async deleteRelationship() {
    throw new Error('Not used');
  },
  async getGraph() {
    return graph;
  },
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(familiesRouter, { familyService: routeService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_A,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('parent relationship cycle validation', () => {
  it('detects direct and transitive parent cycles', () => {
    const chain = [
      {
        id: PARENT_ID,
        subjectId: PERSON_A,
        relatedId: PERSON_B,
        type: RelationshipType.Parent,
      },
      {
        id: CHILD_ID,
        subjectId: PERSON_C,
        relatedId: PERSON_B,
        type: RelationshipType.Child,
      },
    ];

    expect(wouldCreateParentCycle(chain, PERSON_B, PERSON_A)).toBe(true);
    expect(wouldCreateParentCycle(chain, PERSON_C, PERSON_A)).toBe(true);
    expect(wouldCreateParentCycle(chain, PERSON_A, PERSON_C)).toBe(false);
    expect(wouldCreateParentCycle(chain, PERSON_A, PERSON_A)).toBe(true);
  });
});

describe('family graph aggregation', () => {
  it('returns the connected nodes and collapses reverse physical edges', () => {
    expect(graph.nodes.map((node) => node.id)).toEqual([PERSON_A, PERSON_B, PERSON_C]);
    expect(graph.nodes[0]).toMatchObject({
      householdId: HOUSEHOLD_ID,
      householdRole: 'head',
    });
    expect(graph.edges).toEqual([
      {
        id: PARENT_ID,
        source: PERSON_A,
        target: PERSON_C,
        type: RelationshipType.Parent,
      },
      {
        id: SPOUSE_FORWARD_ID,
        source: PERSON_A,
        target: PERSON_B,
        type: RelationshipType.Spouse,
      },
    ]);
  });
});

describe('GET /families/graph', () => {
  it('returns ECharts-ready nodes and edges for the requested person', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/families/graph?person=${PERSON_A}`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json<FamilyGraphDto>()).toEqual(graph);
  });
});
