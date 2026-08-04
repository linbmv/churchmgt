import fastifyJwt from '@fastify/jwt';
import { GroupKind, Role, type GroupTreeNodeDto, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { groupsRouter } from '../../src/modules/groups/router';
import { buildGroupTree, type GroupService } from '../../src/modules/groups/service';

const JWT_SECRET = 'groups-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const MEMBER_ID = '55555555-5555-4555-8555-555555555555';

const root: GroupTreeNodeDto = {
  id: GROUP_ID,
  name: 'North District',
  kind: GroupKind.District,
  parentId: null,
  status: 'active',
  memberCount: 0,
  children: [],
};

const groupService: GroupService = {
  listTree: vi.fn(async () => [root]),
  create: vi.fn(async (input) => ({
    ...root,
    name: input.name,
    kind: input.kind,
    parentId: input.parentId ?? null,
  })),
  update: vi.fn(async (_id, input) => ({ ...root, ...input })),
  remove: vi.fn(async () => undefined),
  listMembers: vi.fn(async () => [
    {
      personId: MEMBER_ID,
      displayName: 'Member One',
      memberRole: 'member' as const,
      validFrom: '2026-08-04',
      validTo: null,
    },
  ]),
  addMember: vi.fn(async (groupId, personId) => ({
    groupId,
    personId,
    memberRole: 'member' as const,
  })),
  removeMember: vi.fn(async (groupId, personId) => ({
    groupId,
    personId,
    memberRole: 'member' as const,
  })),
  setLeader: vi.fn(async (groupId, personId) => ({
    groupId,
    personId,
    memberRole: 'leader' as const,
  })),
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(groupsRouter, { prefix: '/groups', groupService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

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

describe('group tree', () => {
  it('nests child groups and includes active member counts', () => {
    const childId: UUID = '44444444-4444-4444-8444-444444444444';
    const tree = buildGroupTree(
      [
        {
          id: childId,
          name: 'Serving Team',
          kind: GroupKind.Serving,
          parentId: GROUP_ID,
          status: 'active',
        },
        {
          id: GROUP_ID,
          name: 'North District',
          kind: GroupKind.District,
          parentId: null,
          status: 'active',
        },
      ],
      new Map([[childId, 2]]),
    );

    expect(tree).toHaveLength(1);
    expect(tree[0]?.children[0]).toMatchObject({ id: childId, memberCount: 2 });
  });
});

describe('group CRUD routes', () => {
  it('allows authenticated members to read the tree', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/groups',
      headers: { authorization: `Bearer ${token(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([root]);
  });

  it('allows administrators to create groups', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/groups',
      headers: { authorization: `Bearer ${token(Role.Admin)}` },
      payload: { name: 'Gospel Friends', kind: GroupKind.Gospel },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: 'Gospel Friends', kind: GroupKind.Gospel });
  });

  it('rejects group mutations by ordinary members', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/groups/${GROUP_ID}`,
      headers: { authorization: `Bearer ${token(Role.Member)}` },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('group membership routes', () => {
  it('lets a scoped group leader read current members', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token(Role.GroupLeader, GROUP_ID)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()[0]).toMatchObject({ personId: MEMBER_ID, validTo: null });
  });

  it('rejects a group leader outside their assigned group', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/groups/${GROUP_ID}/members`,
      headers: {
        authorization: `Bearer ${token(Role.GroupLeader, '66666666-6666-4666-8666-666666666666')}`,
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('adds a person to a group as a regular member', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token(Role.Admin)}` },
      payload: { personId: MEMBER_ID },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      groupId: GROUP_ID,
      personId: MEMBER_ID,
      memberRole: 'member',
    });
  });

  it('sets the group leader', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: `/groups/${GROUP_ID}/leader`,
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
      payload: { personId: MEMBER_ID },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().memberRole).toBe('leader');
  });

  it('rejects membership changes by group leaders', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token(Role.GroupLeader, GROUP_ID)}` },
      payload: { personId: MEMBER_ID },
    });

    expect(response.statusCode).toBe(403);
  });
});
