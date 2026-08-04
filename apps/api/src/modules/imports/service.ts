import {
  CONTACT_IMPORT_FIELD_HEADER_MAP,
  ContactImportField,
  DuplicateDetectionRule,
  GroupKind,
  PersonType,
  type ContactImportDuplicateMatchDto,
  type ContactExportRequestDto,
  type ContactImportRowDto,
  type UUID,
} from '@pacams/shared';
import { randomUUID } from 'node:crypto';

import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  groupMemberships,
  groups,
  auditEvents,
  pastoralProfiles,
  people,
  personPhones,
  personPrivate,
} from '../../db/schema';
import { getPinyinFields } from '../../lib/pinyin';
import type {
  ContactImportConfirmRequest,
  ContactImportConfirmResponse,
  ContactImportPreviewResponse,
  ContactImportService,
  ContactExportResult,
  ContactExportService,
  ContactExportWorkbookRow,
  ParsedContactImportRow,
} from './types';

function httpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function validateConfirmRow(data: ContactImportRowDto): string[] {
  const errors: string[] = [];

  if (!data.displayName.trim()) errors.push('姓名为必填项');
  if (!Object.values(PersonType).includes(data.personType)) errors.push('联系人类型无效');

  return errors;
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function activeMembershipConditions(today: string): SQL[] {
  return [
    lte(groupMemberships.validFrom, today),
    or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today))!,
  ];
}

function personInGroup(groupId: UUID, today: string): SQL {
  return exists(
    sql`select 1 from ${groupMemberships}
        where ${groupMemberships.personId} = ${people.id}
          and ${groupMemberships.groupId} = ${groupId}
          and ${groupMemberships.validFrom} <= ${today}
          and (${groupMemberships.validTo} is null or ${groupMemberships.validTo} >= ${today})`,
  );
}

export class DatabaseContactImportService implements ContactImportService {
  constructor(private readonly db: Database) {}

  async preview(
    rows: readonly ParsedContactImportRow[],
    duplicateDetectionRule: DuplicateDetectionRule,
  ): Promise<ContactImportPreviewResponse> {
    const names = [...new Set(rows.map((row) => row.data.displayName.trim()).filter(Boolean))];
    const requestedGroupNames = [
      ...new Set(rows.flatMap((row) => row.data.groupNames.map((name) => name.trim()))),
    ].filter(Boolean);
    const [matches, existingGroups] = await Promise.all([
      names.length === 0
        ? []
        : this.db
            .select({
              contactId: people.id,
              displayName: people.displayName,
              birthDate: personPrivate.birthDate,
            })
            .from(people)
            .leftJoin(personPrivate, eq(personPrivate.personId, people.id))
            .where(
              and(
                inArray(people.displayName, names),
                eq(people.status, 'active'),
                isNull(people.archivedAt),
              ),
            ),
      requestedGroupNames.length === 0
        ? []
        : this.db
            .select({ name: groups.name })
            .from(groups)
            .where(and(inArray(groups.name, requestedGroupNames), eq(groups.status, 'active'))),
    ]);
    const matchesByName = new Map<string, ContactImportDuplicateMatchDto[]>();
    const existingGroupNames = new Set(existingGroups.map((group) => group.name));

    for (const match of matches) {
      const values = matchesByName.get(match.displayName) ?? [];
      values.push(match);
      matchesByName.set(match.displayName, values);
    }

    return {
      duplicateDetectionRule,
      rows: rows.map((row) => {
        const sameNameMatches = matchesByName.get(row.data.displayName.trim()) ?? [];
        const duplicateMatches =
          duplicateDetectionRule === DuplicateDetectionRule.SameNameAndBirthDate
            ? sameNameMatches.filter(
                (match) => row.data.birthDate !== null && match.birthDate === row.data.birthDate,
              )
            : sameNameMatches;
        const missingGroups = row.data.groupNames.filter(
          (groupName) => !existingGroupNames.has(groupName),
        );

        return {
          rowNumber: row.rowNumber,
          data: row.data,
          isDuplicate: duplicateMatches.length > 0,
          duplicateDetectionRule,
          duplicateMatches,
          validationErrors: [
            ...row.validationErrors,
            ...missingGroups.map((groupName) => `分组不存在：${groupName}`),
          ],
        };
      }),
    };
  }

  async confirm(request: ContactImportConfirmRequest): Promise<ContactImportConfirmResponse> {
    const selectedRows = request.rows.filter((row) => row.action === 'import');

    for (const row of selectedRows) {
      const errors = validateConfirmRow(row.data);
      if (errors.length > 0) {
        throw httpError(422, 'IMPORT_ROW_INVALID', `第 ${row.rowNumber} 行：${errors.join('；')}`);
      }
    }

    if (selectedRows.length === 0) {
      return {
        importedCount: 0,
        skippedCount: request.rows.length,
        contactIds: [],
      };
    }

    return this.db.transaction(async (transaction) => {
      const requestedGroupNames = [
        ...new Set(selectedRows.flatMap((row) => row.data.groupNames.map((name) => name.trim()))),
      ].filter(Boolean);
      const namedGroups =
        requestedGroupNames.length === 0
          ? []
          : await transaction
              .select({ id: groups.id, name: groups.name })
              .from(groups)
              .where(and(inArray(groups.name, requestedGroupNames), eq(groups.status, 'active')));
      const groupIdsByName = new Map(namedGroups.map((group) => [group.name, group.id]));
      const missingGroupNames = requestedGroupNames.filter((name) => !groupIdsByName.has(name));

      if (missingGroupNames.length > 0) {
        throw httpError(
          422,
          'IMPORT_GROUP_NOT_FOUND',
          `Groups not found: ${missingGroupNames.join(', ')}`,
        );
      }

      if (request.defaultGroupId) {
        const [defaultGroup] = await transaction
          .select({ id: groups.id })
          .from(groups)
          .where(and(eq(groups.id, request.defaultGroupId), eq(groups.status, 'active')))
          .limit(1);

        if (!defaultGroup) {
          throw httpError(422, 'DEFAULT_GROUP_NOT_FOUND', 'Default group not found');
        }
      }

      const needsGospelGroup = selectedRows.some(
        (row) => row.data.personType === PersonType.GospelFriend,
      );
      let gospelGroupId: UUID | null = null;

      if (needsGospelGroup) {
        const [existingGospelGroup] = await transaction
          .select({ id: groups.id })
          .from(groups)
          .where(and(eq(groups.kind, GroupKind.Gospel), eq(groups.status, 'active')))
          .orderBy(asc(groups.name))
          .limit(1);

        if (existingGospelGroup) {
          gospelGroupId = existingGospelGroup.id;
        } else {
          const [createdGospelGroup] = await transaction
            .insert(groups)
            .values({ kind: GroupKind.Gospel, name: '福音朋友', status: 'active' })
            .returning({ id: groups.id });

          if (!createdGospelGroup) {
            throw httpError(500, 'GOSPEL_GROUP_CREATE_FAILED', 'Gospel group could not be created');
          }

          gospelGroupId = createdGospelGroup.id;
        }
      }

      const createdPeople = await transaction
        .insert(people)
        .values(
          selectedRows.map((row) => ({
            displayName: row.data.displayName.trim(),
            gender: row.data.gender,
            personType: row.data.personType,
            ...getPinyinFields(row.data.displayName),
          })),
        )
        .returning({ id: people.id });

      if (createdPeople.length !== selectedRows.length) {
        throw httpError(500, 'CONTACT_IMPORT_FAILED', 'Not all contacts could be created');
      }

      await transaction.insert(personPrivate).values(
        selectedRows.map((row, index) => ({
          personId: createdPeople[index]!.id,
          birthDate: row.data.birthDate,
          email: row.data.email,
          address: row.data.address,
          addressDetail: row.data.addressDetail,
        })),
      );

      await transaction.insert(pastoralProfiles).values(
        selectedRows.map((row, index) => ({
          personId: createdPeople[index]!.id,
          baptismDate: row.data.baptismDate,
          salvationSummary: row.data.salvationSummary,
          spiritualStatus: row.data.spiritualStatus,
          notes: row.data.notes,
        })),
      );

      const phoneValues = selectedRows.flatMap((row, index) =>
        row.data.phone
          ? [
              {
                personId: createdPeople[index]!.id,
                phone: row.data.phone,
                label: row.data.phoneLabel,
                isPrimary: true,
              },
            ]
          : [],
      );

      if (phoneValues.length > 0) {
        await transaction.insert(personPhones).values(phoneValues);
      }

      const today = new Date().toISOString().slice(0, 10);
      const membershipValues = selectedRows.flatMap((row, index) => {
        const groupIds = new Set<UUID>();

        for (const name of row.data.groupNames) {
          const groupId = groupIdsByName.get(name);
          if (groupId) groupIds.add(groupId);
        }

        if (request.defaultGroupId) groupIds.add(request.defaultGroupId);
        if (row.data.personType === PersonType.GospelFriend && gospelGroupId) {
          groupIds.add(gospelGroupId);
        }

        return [...groupIds].map((groupId) => ({
          groupId,
          personId: createdPeople[index]!.id,
          memberRole: 'member',
          validFrom: today,
          validTo: null,
        }));
      });

      if (membershipValues.length > 0) {
        await transaction.insert(groupMemberships).values(membershipValues);
      }

      return {
        importedCount: createdPeople.length,
        skippedCount: request.rows.length - selectedRows.length,
        contactIds: createdPeople.map((person) => person.id),
      };
    });
  }
}

export class LazyDatabaseContactImportService implements ContactImportService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseContactImportService | null = null;

  preview(
    rows: readonly ParsedContactImportRow[],
    duplicateDetectionRule: DuplicateDetectionRule,
  ): Promise<ContactImportPreviewResponse> {
    return this.getService().preview(rows, duplicateDetectionRule);
  }

  confirm(request: ContactImportConfirmRequest): Promise<ContactImportConfirmResponse> {
    return this.getService().confirm(request);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseContactImportService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseContactImportService(this.connection.db);
    }

    return this.service;
  }
}

export class DatabaseContactExportService implements ContactExportService {
  constructor(private readonly db: Database) {}

  async exportContacts(
    actorUserId: UUID,
    ip: string,
    request: ContactExportRequestDto,
  ): Promise<ContactExportResult> {
    return this.db.transaction(async (transaction) => {
      const conditions: SQL[] = [isNull(people.archivedAt), eq(people.status, 'active')];
      const search = request.q?.trim();
      const today = new Date().toISOString().slice(0, 10);

      if (search) {
        const pattern = `%${escapeLike(search.toLowerCase())}%`;
        conditions.push(
          or(
            ilike(people.displayName, pattern),
            ilike(people.pinyinFull, pattern),
            ilike(people.pinyinInitials, pattern),
          )!,
        );
      }

      if (request.group) conditions.push(personInGroup(request.group, today));
      if (request.type) conditions.push(eq(people.personType, request.type));
      if (request.contactIds?.length) conditions.push(inArray(people.id, request.contactIds));

      const personRows = await transaction
        .select({
          id: people.id,
          displayName: people.displayName,
          gender: people.gender,
          personType: people.personType,
          birthDate: personPrivate.birthDate,
          email: personPrivate.email,
          address: personPrivate.address,
          addressDetail: personPrivate.addressDetail,
          baptismDate: pastoralProfiles.baptismDate,
          salvationSummary: pastoralProfiles.salvationSummary,
          spiritualStatus: pastoralProfiles.spiritualStatus,
          notes: pastoralProfiles.notes,
        })
        .from(people)
        .leftJoin(personPrivate, eq(personPrivate.personId, people.id))
        .leftJoin(pastoralProfiles, eq(pastoralProfiles.personId, people.id))
        .where(and(...conditions))
        .orderBy(asc(people.pinyinFull), asc(people.displayName), asc(people.id));
      const personIds = personRows.map((person) => person.id);
      const [phoneRows, membershipRows] =
        personIds.length === 0
          ? [[], []]
          : await Promise.all([
              transaction
                .select({
                  personId: personPhones.personId,
                  phone: personPhones.phone,
                  label: personPhones.label,
                })
                .from(personPhones)
                .where(inArray(personPhones.personId, personIds))
                .orderBy(desc(personPhones.isPrimary), asc(personPhones.id)),
              transaction
                .select({ personId: groupMemberships.personId, groupName: groups.name })
                .from(groupMemberships)
                .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
                .where(
                  and(
                    inArray(groupMemberships.personId, personIds),
                    eq(groups.status, 'active'),
                    ...activeMembershipConditions(today),
                  ),
                )
                .orderBy(asc(groups.name)),
            ]);
      const primaryPhones = new Map<UUID, { phone: string; label: string | null }>();
      const groupNames = new Map<UUID, string[]>();

      for (const phone of phoneRows) {
        if (!primaryPhones.has(phone.personId)) {
          primaryPhones.set(phone.personId, { phone: phone.phone, label: phone.label });
        }
      }

      for (const membership of membershipRows) {
        const names = groupNames.get(membership.personId) ?? [];
        names.push(membership.groupName);
        groupNames.set(membership.personId, names);
      }

      const rows: ContactExportWorkbookRow[] = personRows.map((person) => {
        const primaryPhone = primaryPhones.get(person.id);
        return {
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.DisplayName]]: person.displayName,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.Gender]]: person.gender,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.PersonType]]: person.personType,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.BirthDate]]: person.birthDate,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.Phone]]: primaryPhone?.phone ?? null,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.PhoneLabel]]:
            primaryPhone?.label ?? null,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.Email]]: person.email,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.Address]]: person.address,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.AddressDetail]]: person.addressDetail,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.GroupNames]]:
            groupNames.get(person.id)?.join('，') ?? null,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.BaptismDate]]: person.baptismDate,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.SalvationSummary]]:
            person.salvationSummary,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.SpiritualStatus]]:
            person.spiritualStatus,
          [CONTACT_IMPORT_FIELD_HEADER_MAP[ContactImportField.Notes]]: person.notes,
        };
      });
      const exportId = randomUUID();
      const [auditEvent] = await transaction
        .insert(auditEvents)
        .values({
          actorUserId,
          action: 'contacts.export',
          entity: 'contacts',
          entityId: exportId,
          ip,
        })
        .returning({ id: auditEvents.id });

      if (!auditEvent) {
        throw httpError(500, 'EXPORT_AUDIT_FAILED', 'Export audit event could not be recorded');
      }

      return { rows, auditEventId: auditEvent.id };
    });
  }
}

export class LazyDatabaseContactExportService implements ContactExportService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseContactExportService | null = null;

  exportContacts(
    actorUserId: UUID,
    ip: string,
    request: ContactExportRequestDto,
  ): Promise<ContactExportResult> {
    return this.getService().exportContacts(actorUserId, ip, request);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseContactExportService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseContactExportService(this.connection.db);
    }

    return this.service;
  }
}
