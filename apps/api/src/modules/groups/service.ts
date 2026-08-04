import {
  type GroupMemberOperationResponseDto,
  type GroupMemberRole,
  type GroupKind,
  type GroupTreeNodeDto,
  type UUID,
} from '@pacams/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { groupMemberships, groups, people } from '../../db/schema';

export interface CreateGroupInput {
  name: string;
  kind: GroupKind;
  parentId?: UUID | null;
  status?: 'active' | 'inactive';
}

export interface UpdateGroupInput {
  name?: string;
  kind?: GroupKind;
  parentId?: UUID | null;
  status?: 'active' | 'inactive';
}

export interface GroupMemberDto {
  personId: UUID;
  displayName: string;
  memberRole: GroupMemberRole;
  validFrom: string;
  validTo: string | null;
}

interface GroupRow {
  id: UUID;
  name: string;
  kind: GroupKind;
  parentId: UUID | null;
  status: string;
}

export interface GroupService {
  listTree(): Promise<GroupTreeNodeDto[]>;
  create(input: CreateGroupInput): Promise<GroupTreeNodeDto>;
  update(id: UUID, input: UpdateGroupInput): Promise<GroupTreeNodeDto>;
  remove(id: UUID): Promise<void>;
  listMembers(groupId: UUID): Promise<GroupMemberDto[]>;
  addMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto>;
  removeMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto>;
  setLeader(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto>;
}

function httpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function toGroupRow(row: typeof groups.$inferSelect): GroupRow {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as GroupKind,
    parentId: row.parentId,
    status: row.status,
  };
}

export function buildGroupTree(
  rows: readonly GroupRow[],
  memberCounts: ReadonlyMap<UUID, number> = new Map(),
): GroupTreeNodeDto[] {
  const nodes = new Map<UUID, GroupTreeNodeDto>();

  for (const row of rows) {
    nodes.set(row.id, {
      ...row,
      memberCount: memberCounts.get(row.id) ?? 0,
      children: [],
    });
  }

  const roots: GroupTreeNodeDto[] = [];

  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;

    if (parent && parent.id !== node.id) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortTree = (items: GroupTreeNodeDto[]): void => {
    items.sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'));
    for (const item of items) {
      sortTree(item.children);
    }
  };

  sortTree(roots);
  return roots;
}

export class DatabaseGroupService implements GroupService {
  constructor(private readonly db: Database) {}

  async listTree(): Promise<GroupTreeNodeDto[]> {
    const [groupRows, membershipRows] = await Promise.all([
      this.db.select().from(groups).where(eq(groups.status, 'active')).orderBy(asc(groups.name)),
      this.db
        .select({ groupId: groupMemberships.groupId })
        .from(groupMemberships)
        .where(isNull(groupMemberships.validTo)),
    ]);
    const memberCounts = new Map<UUID, number>();

    for (const membership of membershipRows) {
      memberCounts.set(membership.groupId, (memberCounts.get(membership.groupId) ?? 0) + 1);
    }

    return buildGroupTree(groupRows.map(toGroupRow), memberCounts);
  }

  async create(input: CreateGroupInput): Promise<GroupTreeNodeDto> {
    const name = input.name.trim();

    if (!name) {
      throw httpError(400, 'INVALID_GROUP_NAME', 'Group name is required');
    }

    if (input.parentId) {
      await this.requireGroup(input.parentId);
    }

    const [created] = await this.db
      .insert(groups)
      .values({
        name,
        kind: input.kind,
        parentId: input.parentId ?? null,
        status: input.status ?? 'active',
      })
      .returning();

    if (!created) {
      throw httpError(500, 'GROUP_CREATE_FAILED', 'Group could not be created');
    }

    return { ...toGroupRow(created), memberCount: 0, children: [] };
  }

  async update(id: UUID, input: UpdateGroupInput): Promise<GroupTreeNodeDto> {
    await this.requireGroup(id);

    if (input.parentId !== undefined) {
      await this.assertValidParent(id, input.parentId);
    }

    if (input.name !== undefined && !input.name.trim()) {
      throw httpError(400, 'INVALID_GROUP_NAME', 'Group name is required');
    }

    const changes: Partial<typeof groups.$inferInsert> = {};

    if (input.name !== undefined) changes.name = input.name.trim();
    if (input.kind !== undefined) changes.kind = input.kind;
    if (input.parentId !== undefined) changes.parentId = input.parentId;
    if (input.status !== undefined) changes.status = input.status;

    const [updated] = await this.db
      .update(groups)
      .set(changes)
      .where(eq(groups.id, id))
      .returning();

    if (!updated) {
      throw httpError(404, 'GROUP_NOT_FOUND', 'Group not found');
    }

    const membershipRows = await this.db
      .select({ personId: groupMemberships.personId })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, id), isNull(groupMemberships.validTo)));

    return {
      ...toGroupRow(updated),
      memberCount: membershipRows.length,
      children: [],
    };
  }

  async remove(id: UUID): Promise<void> {
    const removed = await this.db
      .delete(groups)
      .where(eq(groups.id, id))
      .returning({ id: groups.id });

    if (removed.length === 0) {
      throw httpError(404, 'GROUP_NOT_FOUND', 'Group not found');
    }
  }

  async listMembers(groupId: UUID): Promise<GroupMemberDto[]> {
    await this.requireGroup(groupId);

    const rows = await this.db
      .select({
        personId: groupMemberships.personId,
        displayName: people.displayName,
        memberRole: groupMemberships.memberRole,
        validFrom: groupMemberships.validFrom,
        validTo: groupMemberships.validTo,
      })
      .from(groupMemberships)
      .innerJoin(people, eq(groupMemberships.personId, people.id))
      .where(
        and(
          eq(groupMemberships.groupId, groupId),
          isNull(groupMemberships.validTo),
          eq(people.status, 'active'),
          isNull(people.archivedAt),
        ),
      )
      .orderBy(asc(people.displayName));

    return rows.map((row) => ({
      ...row,
      memberRole: row.memberRole as GroupMemberRole,
    }));
  }

  async addMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    await Promise.all([this.requireGroup(groupId), this.requirePerson(personId)]);

    const [existing] = await this.db
      .select({
        memberRole: groupMemberships.memberRole,
        validTo: groupMemberships.validTo,
      })
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.personId, personId)))
      .limit(1);

    if (existing && existing.validTo === null) {
      return {
        groupId,
        personId,
        memberRole: existing.memberRole as GroupMemberRole,
      };
    }

    const [membership] = await this.db
      .insert(groupMemberships)
      .values({ groupId, personId, memberRole: 'member', validFrom: this.today(), validTo: null })
      .onConflictDoUpdate({
        target: [groupMemberships.groupId, groupMemberships.personId],
        set: { memberRole: 'member', validFrom: this.today(), validTo: null },
      })
      .returning({ memberRole: groupMemberships.memberRole });

    if (!membership) {
      throw httpError(500, 'GROUP_MEMBER_ADD_FAILED', 'Group member could not be added');
    }

    return { groupId, personId, memberRole: membership.memberRole as GroupMemberRole };
  }

  async removeMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    await this.requireGroup(groupId);

    const [membership] = await this.db
      .update(groupMemberships)
      .set({ validTo: this.today() })
      .where(
        and(
          eq(groupMemberships.groupId, groupId),
          eq(groupMemberships.personId, personId),
          isNull(groupMemberships.validTo),
        ),
      )
      .returning({ memberRole: groupMemberships.memberRole });

    if (!membership) {
      throw httpError(404, 'GROUP_MEMBER_NOT_FOUND', 'Active group membership not found');
    }

    return { groupId, personId, memberRole: membership.memberRole as GroupMemberRole };
  }

  async setLeader(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    await Promise.all([this.requireGroup(groupId), this.requirePerson(personId)]);

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(groupMemberships)
        .set({ memberRole: 'member' })
        .where(
          and(
            eq(groupMemberships.groupId, groupId),
            eq(groupMemberships.memberRole, 'leader'),
            isNull(groupMemberships.validTo),
          ),
        );

      await transaction
        .insert(groupMemberships)
        .values({ groupId, personId, memberRole: 'leader', validFrom: this.today(), validTo: null })
        .onConflictDoUpdate({
          target: [groupMemberships.groupId, groupMemberships.personId],
          set: { memberRole: 'leader', validFrom: this.today(), validTo: null },
        });
    });

    return { groupId, personId, memberRole: 'leader' };
  }

  private async requireGroup(id: UUID): Promise<typeof groups.$inferSelect> {
    const [group] = await this.db.select().from(groups).where(eq(groups.id, id)).limit(1);

    if (!group) {
      throw httpError(404, 'GROUP_NOT_FOUND', 'Group not found');
    }

    return group;
  }

  private async requirePerson(id: UUID): Promise<void> {
    const [person] = await this.db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.id, id), eq(people.status, 'active'), isNull(people.archivedAt)))
      .limit(1);

    if (!person) {
      throw httpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private async assertValidParent(id: UUID, parentId: UUID | null): Promise<void> {
    if (!parentId) return;

    if (parentId === id) {
      throw httpError(409, 'GROUP_TREE_CYCLE', 'A group cannot be its own parent');
    }

    let current: UUID | null = parentId;
    const visited = new Set<UUID>();

    while (current) {
      if (current === id || visited.has(current)) {
        throw httpError(409, 'GROUP_TREE_CYCLE', 'Group parent would create a cycle');
      }

      visited.add(current);
      current = (await this.requireGroup(current)).parentId;
    }
  }
}

export class LazyDatabaseGroupService implements GroupService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseGroupService | null = null;

  listTree(): Promise<GroupTreeNodeDto[]> {
    return this.getService().listTree();
  }

  create(input: CreateGroupInput): Promise<GroupTreeNodeDto> {
    return this.getService().create(input);
  }

  update(id: UUID, input: UpdateGroupInput): Promise<GroupTreeNodeDto> {
    return this.getService().update(id, input);
  }

  remove(id: UUID): Promise<void> {
    return this.getService().remove(id);
  }

  listMembers(groupId: UUID): Promise<GroupMemberDto[]> {
    return this.getService().listMembers(groupId);
  }

  addMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    return this.getService().addMember(groupId, personId);
  }

  removeMember(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    return this.getService().removeMember(groupId, personId);
  }

  setLeader(groupId: UUID, personId: UUID): Promise<GroupMemberOperationResponseDto> {
    return this.getService().setLeader(groupId, personId);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseGroupService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseGroupService(this.connection.db);
    }

    return this.service;
  }
}
