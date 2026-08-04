import fastifyJwt from '@fastify/jwt';
import { DuplicateDetectionRule, GroupKind, Role, type GroupTreeNodeDto } from '@pacams/shared';
import Fastify, { type InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { groupsRouter } from '../../src/modules/groups/router';
import type { GroupService } from '../../src/modules/groups/service';
import { CONTACT_EXPORT_PERMISSION, contactsImportRouter } from '../../src/modules/imports/router';
import type {
  ContactExportService,
  ContactImportService,
  ContactWorkbookCodec,
} from '../../src/modules/imports/types';

const JWT_SECRET = 'group-matrix-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const MEMBER_ID = '55555555-5555-4555-8555-555555555555';

const group: GroupTreeNodeDto = {
  id: GROUP_ID,
  name: 'North District',
  kind: GroupKind.District,
  parentId: null,
  status: 'active',
  memberCount: 1,
  children: [],
};

const groupService: GroupService = {
  async listTree() {
    return [group];
  },
  async create(input) {
    return { ...group, name: input.name, kind: input.kind };
  },
  async update(_id, input) {
    return { ...group, ...input };
  },
  async remove() {},
  async listMembers() {
    return [
      {
        personId: MEMBER_ID,
        displayName: 'Member One',
        memberRole: 'member' as const,
        validFrom: '2026-08-04',
        validTo: null,
      },
    ];
  },
  async addMember(groupId, personId) {
    return { groupId, personId, memberRole: 'member' as const };
  },
  async removeMember(groupId, personId) {
    return { groupId, personId, memberRole: 'member' as const };
  },
  async setLeader(groupId, personId) {
    return { groupId, personId, memberRole: 'leader' as const };
  },
};

const importService: ContactImportService = {
  async preview(_rows, duplicateDetectionRule) {
    return { duplicateDetectionRule, rows: [] };
  },
  async confirm(request) {
    return { importedCount: 0, skippedCount: request.rows.length, contactIds: [] };
  },
};

const exportService: ContactExportService = {
  async exportContacts() {
    return {
      rows: [],
      auditEventId: '99999999-9999-4999-8999-999999999999',
    };
  },
};

const workbookCodec: ContactWorkbookCodec = {
  async parse() {
    return [];
  },
  async writeExport() {
    return Buffer.from('xlsx');
  },
};

const app = Fastify();
void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(groupsRouter, { prefix: '/groups', groupService });
void app.register(contactsImportRouter, {
  prefix: '/contacts',
  importService,
  exportService,
  workbookCodec,
});

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  const scopeType =
    role === Role.GroupLeader ? 'group' : role === Role.Admin ? CONTACT_EXPORT_PERMISSION : null;
  const scopeId = role === Role.GroupLeader ? GROUP_ID : null;

  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType, scopeId }],
    mustChangePassword: false,
  });
}

const allAllowed: Record<Role, number> = {
  [Role.SuperAdmin]: 200,
  [Role.Admin]: 200,
  [Role.GroupLeader]: 200,
  [Role.Member]: 200,
};

function administratorsOnly(successStatus = 200): Record<Role, number> {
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
    name: 'GET /groups',
    expected: allAllowed,
    request: (token) => ({
      method: 'GET',
      url: '/groups',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /groups',
    expected: administratorsOnly(201),
    request: (token) => ({
      method: 'POST',
      url: '/groups',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Serving Team', kind: GroupKind.Serving },
    }),
  },
  {
    name: 'PATCH /groups/:id',
    expected: administratorsOnly(),
    request: (token) => ({
      method: 'PATCH',
      url: `/groups/${GROUP_ID}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Updated District' },
    }),
  },
  {
    name: 'DELETE /groups/:id',
    expected: administratorsOnly(204),
    request: (token) => ({
      method: 'DELETE',
      url: `/groups/${GROUP_ID}`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'GET /groups/:id/members',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 200,
      [Role.Member]: 403,
    },
    request: (token) => ({
      method: 'GET',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /groups/:id/members',
    expected: administratorsOnly(201),
    request: (token) => ({
      method: 'POST',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token}` },
      payload: { personId: MEMBER_ID },
    }),
  },
  {
    name: 'DELETE /groups/:id/members',
    expected: administratorsOnly(),
    request: (token) => ({
      method: 'DELETE',
      url: `/groups/${GROUP_ID}/members`,
      headers: { authorization: `Bearer ${token}` },
      payload: { personId: MEMBER_ID },
    }),
  },
  {
    name: 'PUT /groups/:id/leader',
    expected: administratorsOnly(),
    request: (token) => ({
      method: 'PUT',
      url: `/groups/${GROUP_ID}/leader`,
      headers: { authorization: `Bearer ${token}` },
      payload: { personId: MEMBER_ID },
    }),
  },
  {
    name: 'POST /contacts/import',
    expected: administratorsOnly(),
    request: (token) => ({
      method: 'POST',
      url: '/contacts/import',
      headers: { authorization: `Bearer ${token}` },
      payload: { duplicateDetectionRule: DuplicateDetectionRule.SameName, rows: [] },
    }),
  },
  {
    name: 'GET /contacts/export',
    expected: administratorsOnly(),
    request: (token) => ({
      method: 'GET',
      url: '/contacts/export',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
];

describe('groups and import/export permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(accessToken(role)));
        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }
});
