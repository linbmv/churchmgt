import fastifyJwt from '@fastify/jwt';
import {
  RelationshipConflictCode,
  RelationshipSuggestionKind,
  RelationshipType,
  Role,
  type CreateRelationshipResponseDto,
  type FamilyViewDto,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Database } from '../../src/db/client';
import { familiesRouter } from '../../src/modules/families/router';
import {
  DatabaseFamilyService,
  SpouseConflictError,
  inverseRelationshipType,
} from '../../src/modules/families/service';
import type { FamilyService } from '../../src/modules/families/types';

const JWT_SECRET = 'relationship-create-secret-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_A = '22222222-2222-4222-8222-222222222222';
const PERSON_B = '33333333-3333-4333-8333-333333333333';
const PERSON_C = '44444444-4444-4444-8444-444444444444';
const FORWARD_ID = '55555555-5555-4555-8555-555555555555';
const REVERSE_ID = '66666666-6666-4666-8666-666666666666';

function queryResult(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const query = {
    from: () => query,
    innerJoin: () => query,
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    for: () => promise,
    then: promise.then.bind(promise),
  };

  return query;
}

function databaseWithResults(results: unknown[][]) {
  const inserted: unknown[] = [];
  const insert = vi.fn(() => ({
    values: (values: unknown) => {
      inserted.push(values);
      return { onConflictDoNothing: vi.fn(async () => undefined) };
    },
  }));
  const transactionContext = {
    select: vi.fn(() => queryResult(results.shift() ?? [])),
    insert,
  };
  const transaction = vi.fn(
    async (callback: (context: typeof transactionContext) => Promise<unknown>) =>
      callback(transactionContext),
  );

  return {
    database: { transaction } as unknown as Database,
    insert,
    inserted,
    transaction,
  };
}

const spouseResponse: CreateRelationshipResponseDto = {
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
  suggestions: [
    {
      kind: RelationshipSuggestionKind.CommonChild,
      child: { id: PERSON_C, displayName: 'Child' },
      parentIds: [PERSON_A, PERSON_B],
    },
  ],
};

const emptyFamily: FamilyViewDto = {
  personId: PERSON_A,
  household: null,
  relationships: [],
};

const routeService: FamilyService = {
  async getFamily() {
    return emptyFamily;
  },
  async createRelationship(input) {
    if (input.relatedId === PERSON_C) {
      throw new SpouseConflictError({
        code: RelationshipConflictCode.SpouseExists,
        message: 'The person already has a spouse relationship',
        personId: PERSON_C,
        existingSpouse: { id: PERSON_B, displayName: 'Existing Spouse' },
        canOverride: false,
      });
    }

    return spouseResponse;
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

describe('relationship pair creation', () => {
  it('maps each relationship type to its reverse type', () => {
    expect(inverseRelationshipType(RelationshipType.Spouse)).toBe(RelationshipType.Spouse);
    expect(inverseRelationshipType(RelationshipType.Parent)).toBe(RelationshipType.Child);
    expect(inverseRelationshipType(RelationshipType.Child)).toBe(RelationshipType.Parent);
    expect(inverseRelationshipType(RelationshipType.Sibling)).toBe(RelationshipType.Sibling);
  });

  it('writes parent and child edges in one transaction', async () => {
    const rows = [
      [
        { id: PERSON_A, displayName: 'Parent' },
        { id: PERSON_B, displayName: 'Child' },
      ],
      [],
      [
        {
          id: FORWARD_ID,
          subjectId: PERSON_A,
          relatedId: PERSON_B,
          type: RelationshipType.Parent,
        },
        {
          id: REVERSE_ID,
          subjectId: PERSON_B,
          relatedId: PERSON_A,
          type: RelationshipType.Child,
        },
      ],
    ];
    const fake = databaseWithResults(rows);
    const service = new DatabaseFamilyService(fake.database);

    const result = await service.createRelationship({
      subjectId: PERSON_A,
      relatedId: PERSON_B,
      type: RelationshipType.Parent,
    });

    expect(fake.transaction).toHaveBeenCalledOnce();
    expect(fake.insert).toHaveBeenCalledOnce();
    expect(fake.inserted[0]).toEqual([
      { subjectId: PERSON_A, relatedId: PERSON_B, type: RelationshipType.Parent },
      { subjectId: PERSON_B, relatedId: PERSON_A, type: RelationshipType.Child },
    ]);
    expect(result.relationship.type).toBe(RelationshipType.Parent);
    expect(result.reverseRelationship.type).toBe(RelationshipType.Child);
  });

  it('rejects a parent edge that closes an existing parent chain', async () => {
    const fake = databaseWithResults([
      [
        { id: PERSON_A, displayName: 'Parent' },
        { id: PERSON_B, displayName: 'Child' },
      ],
      [
        {
          id: FORWARD_ID,
          subjectId: PERSON_A,
          relatedId: PERSON_B,
          type: RelationshipType.Parent,
        },
        {
          id: REVERSE_ID,
          subjectId: PERSON_B,
          relatedId: PERSON_A,
          type: RelationshipType.Child,
        },
      ],
    ]);
    const service = new DatabaseFamilyService(fake.database);

    await expect(
      service.createRelationship({
        subjectId: PERSON_B,
        relatedId: PERSON_A,
        type: RelationshipType.Parent,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'RELATIONSHIP_PARENT_CYCLE',
    });
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it('returns common-child suggestions after creating spouses', async () => {
    const rows = [
      [
        { id: PERSON_A, displayName: 'First Spouse' },
        { id: PERSON_B, displayName: 'Second Spouse' },
      ],
      [],
      [spouseResponse.relationship, spouseResponse.reverseRelationship],
      [
        { id: PERSON_C, displayName: 'Child' },
        { id: PERSON_C, displayName: 'Child' },
      ],
    ];
    const fake = databaseWithResults(rows);
    const service = new DatabaseFamilyService(fake.database);

    const result = await service.createRelationship({
      subjectId: PERSON_A,
      relatedId: PERSON_B,
      type: RelationshipType.Spouse,
    });

    expect(result.suggestions).toEqual(spouseResponse.suggestions);
  });

  it('rejects a spouse conflict before inserting either edge', async () => {
    const fake = databaseWithResults([
      [
        { id: PERSON_A, displayName: 'First Spouse' },
        { id: PERSON_B, displayName: 'Second Spouse' },
      ],
      [{ personId: PERSON_B, spouseId: PERSON_C, spouseDisplayName: 'Existing Spouse' }],
    ]);
    const service = new DatabaseFamilyService(fake.database);

    await expect(
      service.createRelationship({
        subjectId: PERSON_A,
        relatedId: PERSON_B,
        type: RelationshipType.Spouse,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      conflict: {
        code: RelationshipConflictCode.SpouseExists,
        personId: PERSON_B,
        existingSpouse: { id: PERSON_C, displayName: 'Existing Spouse' },
      },
    });
    expect(fake.insert).not.toHaveBeenCalled();
  });
});

describe('POST /relationships', () => {
  it('returns the forward edge, reverse edge, and suggestions', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/relationships',
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { subjectId: PERSON_A, relatedId: PERSON_B, type: RelationshipType.Spouse },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(spouseResponse);
  });

  it('returns spouse conflict details with status 409', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/relationships',
      headers: { authorization: `Bearer ${accessToken(Role.SuperAdmin)}` },
      payload: { subjectId: PERSON_A, relatedId: PERSON_C, type: RelationshipType.Spouse },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: RelationshipConflictCode.SpouseExists,
      message: 'The person already has a spouse relationship',
      personId: PERSON_C,
      existingSpouse: { id: PERSON_B, displayName: 'Existing Spouse' },
      canOverride: false,
    });
  });
});
