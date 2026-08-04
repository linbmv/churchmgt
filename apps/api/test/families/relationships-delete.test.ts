import fastifyJwt from '@fastify/jwt';
import { RelationshipType, Role, type FamilyViewDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Database } from '../../src/db/client';
import { familiesRouter } from '../../src/modules/families/router';
import { DatabaseFamilyService, familyHttpError } from '../../src/modules/families/service';
import type { DeleteRelationshipResponse, FamilyService } from '../../src/modules/families/types';

const JWT_SECRET = 'relationship-delete-secret-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_A = '22222222-2222-4222-8222-222222222222';
const PERSON_B = '33333333-3333-4333-8333-333333333333';
const FORWARD_ID = '44444444-4444-4444-8444-444444444444';
const REVERSE_ID = '55555555-5555-4555-8555-555555555555';

const forward = {
  id: FORWARD_ID,
  subjectId: PERSON_A,
  relatedId: PERSON_B,
  type: RelationshipType.Parent,
};

const reverse = {
  id: REVERSE_ID,
  subjectId: PERSON_B,
  relatedId: PERSON_A,
  type: RelationshipType.Child,
};

const deleteResponse: DeleteRelationshipResponse = {
  removedRelationships: [forward, reverse],
};

function queryResult(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const query = {
    from: () => query,
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    for: () => promise,
    then: promise.then.bind(promise),
  };

  return query;
}

function databaseForDelete(selectResults: unknown[][], removedRows: unknown[]) {
  const returning = vi.fn(async () => removedRows);
  const remove = vi.fn(() => ({
    where: () => ({ returning }),
  }));
  const transactionContext = {
    select: vi.fn(() => queryResult(selectResults.shift() ?? [])),
    delete: remove,
  };
  const transaction = vi.fn(
    async (callback: (context: typeof transactionContext) => Promise<unknown>) =>
      callback(transactionContext),
  );

  return {
    database: { transaction } as unknown as Database,
    remove,
    returning,
    transaction,
  };
}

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
  async deleteRelationship(_id, confirm) {
    if (!confirm) {
      throw familyHttpError(
        400,
        'RELATIONSHIP_DELETE_CONFIRMATION_REQUIRED',
        'Relationship deletion must be confirmed',
      );
    }

    return deleteResponse;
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

describe('relationship pair deletion', () => {
  it('deletes the selected edge and exact reverse edge in one transaction', async () => {
    const fake = databaseForDelete(
      [[forward], [{ id: PERSON_A }, { id: PERSON_B }], [forward]],
      [reverse, forward],
    );
    const service = new DatabaseFamilyService(fake.database);

    const result = await service.deleteRelationship(FORWARD_ID, true);

    expect(fake.transaction).toHaveBeenCalledOnce();
    expect(fake.remove).toHaveBeenCalledOnce();
    expect(fake.returning).toHaveBeenCalledOnce();
    expect(result).toEqual(deleteResponse);
  });

  it('requires confirmation before opening a transaction', async () => {
    const fake = databaseForDelete([], []);
    const service = new DatabaseFamilyService(fake.database);

    await expect(service.deleteRelationship(FORWARD_ID, false)).rejects.toMatchObject({
      statusCode: 400,
      code: 'RELATIONSHIP_DELETE_CONFIRMATION_REQUIRED',
    });
    expect(fake.transaction).not.toHaveBeenCalled();
  });

  it('returns 404 when the selected edge does not exist', async () => {
    const fake = databaseForDelete([[]], []);
    const service = new DatabaseFamilyService(fake.database);

    await expect(service.deleteRelationship(FORWARD_ID, true)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RELATIONSHIP_NOT_FOUND',
    });
    expect(fake.remove).not.toHaveBeenCalled();
  });
});

describe('DELETE /relationships/:id', () => {
  it('returns every relationship removed by the confirmed operation', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/relationships/${FORWARD_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { confirm: true },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(deleteResponse);
  });

  it('rejects deletion without explicit confirmation', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/relationships/${FORWARD_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.SuperAdmin)}` },
      payload: { confirm: false },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'RELATIONSHIP_DELETE_CONFIRMATION_REQUIRED',
    });
  });
});
