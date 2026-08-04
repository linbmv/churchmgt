import {
  RelationshipConflictCode,
  RelationshipSuggestionKind,
  RelationshipType,
  type CommonChildRelationshipSuggestionDto,
  type CreateRelationshipRequestDto,
  type CreateRelationshipResponseDto,
  type FamilyGraphDto,
  type FamilyGraphEdgeDto,
  type FamilyGraphNodeDto,
  type FamilyHouseholdDto,
  type FamilyRelationshipDto,
  type FamilyViewDto,
  type HouseholdMemberRole,
  type PersonType,
  type PersonRelationship,
  type SpouseConflictWarningResponseDto,
  type UUID,
} from '@pacams/shared';
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { householdMembers, households, people, personRelationships } from '../../db/schema';
import type { DeleteRelationshipResponse, FamilyService } from './types';

export function familyHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

export class SpouseConflictError extends Error {
  readonly statusCode = 409;
  readonly code = RelationshipConflictCode.SpouseExists;

  constructor(readonly conflict: SpouseConflictWarningResponseDto) {
    super(conflict.message);
    this.name = 'SpouseConflictError';
  }
}

export function inverseRelationshipType(type: RelationshipType): RelationshipType {
  switch (type) {
    case RelationshipType.Parent:
      return RelationshipType.Child;
    case RelationshipType.Child:
      return RelationshipType.Parent;
    case RelationshipType.Spouse:
      return RelationshipType.Spouse;
    case RelationshipType.Sibling:
      return RelationshipType.Sibling;
  }
}

function toPersonRelationship(row: typeof personRelationships.$inferSelect): PersonRelationship {
  return {
    id: row.id,
    subjectId: row.subjectId,
    relatedId: row.relatedId,
    type: row.type as RelationshipType,
  };
}

interface RelationshipEdgeInput {
  id: UUID;
  subjectId: UUID;
  relatedId: UUID;
  type: string;
}

interface GraphPersonInput {
  id: UUID;
  displayName: string;
  personType: string;
  status: string;
}

interface GraphHouseholdMemberInput {
  householdId: UUID;
  personId: UUID;
  role: string;
}

export function wouldCreateParentCycle(
  relationships: readonly RelationshipEdgeInput[],
  parentId: UUID,
  childId: UUID,
): boolean {
  if (parentId === childId) {
    return true;
  }

  const childrenByParent = new Map<UUID, Set<UUID>>();

  for (const relationship of relationships) {
    let existingParentId: UUID;
    let existingChildId: UUID;

    if (relationship.type === RelationshipType.Parent) {
      existingParentId = relationship.subjectId;
      existingChildId = relationship.relatedId;
    } else if (relationship.type === RelationshipType.Child) {
      existingParentId = relationship.relatedId;
      existingChildId = relationship.subjectId;
    } else {
      continue;
    }

    const children = childrenByParent.get(existingParentId) ?? new Set<UUID>();
    children.add(existingChildId);
    childrenByParent.set(existingParentId, children);
  }

  const pending = [childId];
  const visited = new Set<UUID>();

  while (pending.length > 0) {
    const current = pending.pop()!;

    if (current === parentId) {
      return true;
    }

    if (visited.has(current)) {
      continue;
    }

    visited.add(current);
    pending.push(...(childrenByParent.get(current) ?? []));
  }

  return false;
}

function normalizedGraphEdge(relationship: RelationshipEdgeInput): FamilyGraphEdgeDto | null {
  if (relationship.type === RelationshipType.Parent) {
    return {
      id: relationship.id,
      source: relationship.subjectId,
      target: relationship.relatedId,
      type: RelationshipType.Parent,
    };
  }

  if (relationship.type === RelationshipType.Child) {
    return {
      id: relationship.id,
      source: relationship.relatedId,
      target: relationship.subjectId,
      type: RelationshipType.Parent,
    };
  }

  if (
    relationship.type !== RelationshipType.Spouse &&
    relationship.type !== RelationshipType.Sibling
  ) {
    return null;
  }

  const [source, target] = [relationship.subjectId, relationship.relatedId].sort();

  return {
    id: relationship.id,
    source: source!,
    target: target!,
    type: relationship.type,
  };
}

export function buildFamilyGraph(
  personId: UUID,
  peopleRows: readonly GraphPersonInput[],
  relationshipRows: readonly RelationshipEdgeInput[],
  householdRows: readonly GraphHouseholdMemberInput[],
): FamilyGraphDto {
  const peopleById = new Map(peopleRows.map((person) => [person.id, person]));
  const adjacency = new Map<UUID, Set<UUID>>();

  for (const relationship of relationshipRows) {
    if (!peopleById.has(relationship.subjectId) || !peopleById.has(relationship.relatedId)) {
      continue;
    }

    const subjectNeighbors = adjacency.get(relationship.subjectId) ?? new Set<UUID>();
    const relatedNeighbors = adjacency.get(relationship.relatedId) ?? new Set<UUID>();
    subjectNeighbors.add(relationship.relatedId);
    relatedNeighbors.add(relationship.subjectId);
    adjacency.set(relationship.subjectId, subjectNeighbors);
    adjacency.set(relationship.relatedId, relatedNeighbors);
  }

  const connectedIds = new Set<UUID>();
  const pending = [personId];

  while (pending.length > 0) {
    const current = pending.pop()!;

    if (connectedIds.has(current) || !peopleById.has(current)) {
      continue;
    }

    connectedIds.add(current);
    pending.push(...(adjacency.get(current) ?? []));
  }

  const householdByPerson = new Map<UUID, GraphHouseholdMemberInput>();

  for (const membership of householdRows) {
    if (!connectedIds.has(membership.personId)) {
      continue;
    }

    const existing = householdByPerson.get(membership.personId);

    if (!existing || membership.householdId.localeCompare(existing.householdId) < 0) {
      householdByPerson.set(membership.personId, membership);
    }
  }

  const nodes: FamilyGraphNodeDto[] = peopleRows
    .filter((person) => connectedIds.has(person.id))
    .map((person) => {
      const membership = householdByPerson.get(person.id);

      return {
        ...person,
        personType: person.personType as PersonType,
        householdId: membership?.householdId ?? null,
        householdRole: (membership?.role as HouseholdMemberRole | undefined) ?? null,
      };
    })
    .sort(
      (left, right) =>
        left.displayName.localeCompare(right.displayName, 'zh-Hans-CN') ||
        left.id.localeCompare(right.id),
    );
  const logicalEdges = new Map<string, { edge: FamilyGraphEdgeDto; originalType: string }>();

  for (const relationship of relationshipRows) {
    if (!connectedIds.has(relationship.subjectId) || !connectedIds.has(relationship.relatedId)) {
      continue;
    }

    const edge = normalizedGraphEdge(relationship);

    if (!edge) {
      continue;
    }

    const key = `${edge.type}:${edge.source}:${edge.target}`;
    const existing = logicalEdges.get(key);

    if (
      !existing ||
      (existing.originalType === RelationshipType.Child &&
        relationship.type === RelationshipType.Parent) ||
      (existing.originalType === relationship.type && edge.id.localeCompare(existing.edge.id) < 0)
    ) {
      logicalEdges.set(key, { edge, originalType: relationship.type });
    }
  }

  const edges = [...logicalEdges.values()]
    .map(({ edge }) => edge)
    .sort(
      (left, right) =>
        left.type.localeCompare(right.type) ||
        left.source.localeCompare(right.source) ||
        left.target.localeCompare(right.target) ||
        left.id.localeCompare(right.id),
    );

  return { nodes, edges };
}

export class DatabaseFamilyService implements FamilyService {
  constructor(private readonly db: Database) {}

  async getFamily(personId: UUID): Promise<FamilyViewDto> {
    const [person] = await this.db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.id, personId), eq(people.status, 'active'), isNull(people.archivedAt)))
      .limit(1);

    if (!person) {
      throw familyHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }

    const [relationshipRows, householdRows] = await Promise.all([
      this.db
        .select({
          id: personRelationships.id,
          subjectId: personRelationships.subjectId,
          relatedId: personRelationships.relatedId,
          type: personRelationships.type,
          relatedDisplayName: people.displayName,
        })
        .from(personRelationships)
        .innerJoin(people, eq(people.id, personRelationships.relatedId))
        .where(
          and(
            eq(personRelationships.subjectId, personId),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        )
        .orderBy(asc(people.displayName), asc(personRelationships.id)),
      this.db
        .select({
          id: households.id,
          name: households.name,
          address: households.address,
        })
        .from(householdMembers)
        .innerJoin(households, eq(households.id, householdMembers.householdId))
        .where(eq(householdMembers.personId, personId))
        .orderBy(asc(households.name), asc(households.id))
        .limit(1),
    ]);
    const householdRow = householdRows[0];
    let household: FamilyHouseholdDto | null = null;

    if (householdRow) {
      const memberRows = await this.db
        .select({
          id: people.id,
          displayName: people.displayName,
          role: householdMembers.role,
        })
        .from(householdMembers)
        .innerJoin(people, eq(people.id, householdMembers.personId))
        .where(
          and(
            eq(householdMembers.householdId, householdRow.id),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        )
        .orderBy(asc(people.displayName), asc(people.id));

      household = {
        ...householdRow,
        members: memberRows.map((member) => ({
          ...member,
          role: member.role as HouseholdMemberRole,
        })),
      };
    }

    const relationships: FamilyRelationshipDto[] = relationshipRows.map((relationship) => ({
      id: relationship.id,
      subjectId: relationship.subjectId,
      relatedId: relationship.relatedId,
      type: relationship.type as RelationshipType,
      relatedPerson: {
        id: relationship.relatedId,
        displayName: relationship.relatedDisplayName,
      },
    }));

    return { personId, household, relationships };
  }

  async createRelationship(
    input: CreateRelationshipRequestDto,
  ): Promise<CreateRelationshipResponseDto> {
    if (input.subjectId === input.relatedId) {
      throw familyHttpError(
        409,
        'RELATIONSHIP_SELF_REFERENCE',
        'A person cannot be related to themselves',
      );
    }

    return this.db.transaction(async (transaction) => {
      const personIds = [input.subjectId, input.relatedId].sort();
      const personRows = await transaction
        .select({ id: people.id, displayName: people.displayName })
        .from(people)
        .where(
          and(
            inArray(people.id, personIds),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        )
        .orderBy(asc(people.id))
        .for('update');

      if (personRows.length !== 2) {
        throw familyHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
      }

      if (input.type === RelationshipType.Parent || input.type === RelationshipType.Child) {
        const parentId = input.type === RelationshipType.Parent ? input.subjectId : input.relatedId;
        const childId = input.type === RelationshipType.Parent ? input.relatedId : input.subjectId;
        const parentRelationshipRows = await transaction
          .select({
            id: personRelationships.id,
            subjectId: personRelationships.subjectId,
            relatedId: personRelationships.relatedId,
            type: personRelationships.type,
          })
          .from(personRelationships)
          .where(
            inArray(personRelationships.type, [RelationshipType.Parent, RelationshipType.Child]),
          );

        if (wouldCreateParentCycle(parentRelationshipRows, parentId, childId)) {
          throw familyHttpError(
            409,
            'RELATIONSHIP_PARENT_CYCLE',
            'Parent relationship would create a cycle',
          );
        }
      }

      if (input.type === RelationshipType.Spouse) {
        const spouseRows = await transaction
          .select({
            personId: personRelationships.subjectId,
            spouseId: personRelationships.relatedId,
            spouseDisplayName: people.displayName,
          })
          .from(personRelationships)
          .innerJoin(people, eq(people.id, personRelationships.relatedId))
          .where(
            and(
              inArray(personRelationships.subjectId, [input.relatedId, input.subjectId]),
              eq(personRelationships.type, RelationshipType.Spouse),
            ),
          )
          .orderBy(asc(personRelationships.id));
        const conflictingSpouse =
          spouseRows.find(
            (relationship) =>
              relationship.personId === input.relatedId &&
              relationship.spouseId !== input.subjectId,
          ) ??
          spouseRows.find(
            (relationship) =>
              relationship.personId === input.subjectId &&
              relationship.spouseId !== input.relatedId,
          );

        if (conflictingSpouse) {
          throw new SpouseConflictError({
            code: RelationshipConflictCode.SpouseExists,
            message: 'The person already has a spouse relationship',
            personId: conflictingSpouse.personId,
            existingSpouse: {
              id: conflictingSpouse.spouseId,
              displayName: conflictingSpouse.spouseDisplayName,
            },
            canOverride: false,
          });
        }
      }

      const reverseType = inverseRelationshipType(input.type);

      await transaction
        .insert(personRelationships)
        .values([
          {
            subjectId: input.subjectId,
            relatedId: input.relatedId,
            type: input.type,
          },
          {
            subjectId: input.relatedId,
            relatedId: input.subjectId,
            type: reverseType,
          },
        ])
        .onConflictDoNothing({
          target: [
            personRelationships.subjectId,
            personRelationships.relatedId,
            personRelationships.type,
          ],
        });

      const relationshipRows = await transaction
        .select()
        .from(personRelationships)
        .where(
          or(
            and(
              eq(personRelationships.subjectId, input.subjectId),
              eq(personRelationships.relatedId, input.relatedId),
              eq(personRelationships.type, input.type),
            ),
            and(
              eq(personRelationships.subjectId, input.relatedId),
              eq(personRelationships.relatedId, input.subjectId),
              eq(personRelationships.type, reverseType),
            ),
          ),
        );
      const relationshipRow = relationshipRows.find(
        (relationship) =>
          relationship.subjectId === input.subjectId &&
          relationship.relatedId === input.relatedId &&
          relationship.type === input.type,
      );
      const reverseRelationshipRow = relationshipRows.find(
        (relationship) =>
          relationship.subjectId === input.relatedId &&
          relationship.relatedId === input.subjectId &&
          relationship.type === reverseType,
      );

      if (!relationshipRow || !reverseRelationshipRow) {
        throw familyHttpError(
          500,
          'RELATIONSHIP_CREATE_FAILED',
          'Relationship pair could not be created',
        );
      }

      let suggestions: CommonChildRelationshipSuggestionDto[] = [];

      if (input.type === RelationshipType.Spouse) {
        const childRows = await transaction
          .select({
            id: people.id,
            displayName: people.displayName,
          })
          .from(personRelationships)
          .innerJoin(people, eq(people.id, personRelationships.relatedId))
          .where(
            and(
              inArray(personRelationships.subjectId, [input.subjectId, input.relatedId]),
              eq(personRelationships.type, RelationshipType.Parent),
              eq(people.status, 'active'),
              isNull(people.archivedAt),
            ),
          )
          .orderBy(asc(people.displayName), asc(people.id));
        const children = new Map<UUID, { id: UUID; displayName: string }>();

        for (const child of childRows) {
          children.set(child.id, child);
        }

        suggestions = [...children.values()].map((child) => ({
          kind: RelationshipSuggestionKind.CommonChild,
          child,
          parentIds: [input.subjectId, input.relatedId],
        }));
      }

      return {
        relationship: toPersonRelationship(relationshipRow),
        reverseRelationship: toPersonRelationship(reverseRelationshipRow),
        suggestions,
      };
    });
  }

  async deleteRelationship(id: UUID, confirm: boolean): Promise<DeleteRelationshipResponse> {
    if (!confirm) {
      throw familyHttpError(
        400,
        'RELATIONSHIP_DELETE_CONFIRMATION_REQUIRED',
        'Relationship deletion must be confirmed',
      );
    }

    return this.db.transaction(async (transaction) => {
      const [initialRelationship] = await transaction
        .select()
        .from(personRelationships)
        .where(eq(personRelationships.id, id))
        .limit(1);

      if (!initialRelationship) {
        throw familyHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Relationship not found');
      }

      await transaction
        .select({ id: people.id })
        .from(people)
        .where(
          inArray(people.id, [initialRelationship.subjectId, initialRelationship.relatedId].sort()),
        )
        .orderBy(asc(people.id))
        .for('update');

      const [relationship] = await transaction
        .select()
        .from(personRelationships)
        .where(eq(personRelationships.id, id))
        .limit(1)
        .for('update');

      if (!relationship) {
        throw familyHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Relationship not found');
      }

      const reverseType = inverseRelationshipType(relationship.type as RelationshipType);
      const removedRows = await transaction
        .delete(personRelationships)
        .where(
          or(
            eq(personRelationships.id, relationship.id),
            and(
              eq(personRelationships.subjectId, relationship.relatedId),
              eq(personRelationships.relatedId, relationship.subjectId),
              eq(personRelationships.type, reverseType),
            ),
          ),
        )
        .returning();
      const removedRelationships = removedRows
        .sort((left, right) => Number(right.id === id) - Number(left.id === id))
        .map(toPersonRelationship);

      return { removedRelationships };
    });
  }

  async getGraph(personId: UUID): Promise<FamilyGraphDto> {
    const [personRows, relationshipRows, householdRows] = await Promise.all([
      this.db
        .select({
          id: people.id,
          displayName: people.displayName,
          personType: people.personType,
          status: people.status,
        })
        .from(people)
        .where(isNull(people.archivedAt))
        .orderBy(asc(people.displayName), asc(people.id)),
      this.db
        .select({
          id: personRelationships.id,
          subjectId: personRelationships.subjectId,
          relatedId: personRelationships.relatedId,
          type: personRelationships.type,
        })
        .from(personRelationships)
        .orderBy(asc(personRelationships.id)),
      this.db
        .select({
          householdId: householdMembers.householdId,
          personId: householdMembers.personId,
          role: householdMembers.role,
        })
        .from(householdMembers)
        .orderBy(asc(householdMembers.personId), asc(householdMembers.householdId)),
    ]);
    const requestedPerson = personRows.find((person) => person.id === personId);

    if (!requestedPerson || requestedPerson.status !== 'active') {
      throw familyHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }

    return buildFamilyGraph(personId, personRows, relationshipRows, householdRows);
  }
}

export class LazyDatabaseFamilyService implements FamilyService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseFamilyService | null = null;

  getFamily(personId: UUID): Promise<FamilyViewDto> {
    return this.getService().getFamily(personId);
  }

  createRelationship(input: CreateRelationshipRequestDto): Promise<CreateRelationshipResponseDto> {
    return this.getService().createRelationship(input);
  }

  deleteRelationship(id: UUID, confirm: boolean): Promise<DeleteRelationshipResponse> {
    return this.getService().deleteRelationship(id, confirm);
  }

  getGraph(personId: UUID): Promise<FamilyGraphDto> {
    return this.getService().getGraph(personId);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseFamilyService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseFamilyService(this.connection.db);
    }

    return this.service;
  }
}
