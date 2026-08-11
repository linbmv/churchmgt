import {
  PersonType,
  Role,
  type ContactDetailDto,
  type ContactDetailResponseDto,
  type ContactPhoneInputDto,
  type ContactListItemDto,
  type ContactListQueryDto,
  type ContactListResponseDto,
  type ContactRevealRequestDto,
  type ContactRevealResponseDto,
  type CreateContactRequestDto,
  type MaskedContactListItemDto,
  type MaskedContactDetailDto,
  type MaskedPhone,
  type UpdateContactRequestDto,
  type UUID,
} from '@pacams/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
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
  auditEvents,
  groupMemberships,
  groups,
  pastoralProfiles,
  people,
  personPhones,
  personPrivate,
} from '../../db/schema';
import { maskPhone } from '../../guards';
import { getPinyinFields } from '../../lib/pinyin';
import {
  canReadContact,
  canCreateContact,
  canUpdateContact,
  isContactAdministrator,
  isContactGroupLeader,
  leaderGroupIds,
} from './access';
import type { ContactActor, ContactsService } from './types';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function contactHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function activeMembershipConditions(today: string): SQL[] {
  return [
    lte(groupMemberships.validFrom, today),
    or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today))!,
  ];
}

function personInGroups(groupIds: readonly UUID[], today: string): SQL {
  if (groupIds.length === 0) {
    return sql`false`;
  }

  return sql`exists (
        select 1 from ${groupMemberships}
        where ${groupMemberships.personId} = ${people.id}
          and ${inArray(groupMemberships.groupId, [...groupIds])}
          and ${groupMemberships.validFrom} <= ${today}
          and (${groupMemberships.validTo} is null or ${groupMemberships.validTo} >= ${today})
      )`;
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function normalizePhones(inputs: readonly ContactPhoneInputDto[]): ContactPhoneInputDto[] {
  if (inputs.filter((phone) => phone.isPrimary).length > 1) {
    throw contactHttpError(400, 'MULTIPLE_PRIMARY_PHONES', 'Only one primary phone is allowed');
  }

  const ids = inputs.flatMap((phone) => (phone.id ? [phone.id] : []));
  if (new Set(ids).size !== ids.length) {
    throw contactHttpError(400, 'DUPLICATE_PHONE_ID', 'Phone ids must be unique');
  }

  return inputs.map((phone) => {
    const value = phone.phone.trim();

    if (!value) {
      throw contactHttpError(400, 'INVALID_PHONE', 'Phone number is required');
    }

    return {
      ...(phone.id ? { id: phone.id } : {}),
      phone: value,
      label: phone.label?.trim() || null,
      isPrimary: phone.isPrimary ?? false,
    };
  });
}

function normalizeNullableText(value: string | null): string | null {
  return value?.trim() || null;
}

export class DatabaseContactsService implements ContactsService {
  constructor(private readonly db: Database) {}

  async list(actor: ContactActor, query: ContactListQueryDto): Promise<ContactListResponseDto> {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.trunc(query.pageSize ?? DEFAULT_PAGE_SIZE)),
    );
    const today = new Date().toISOString().slice(0, 10);
    const conditions: SQL[] = [isNull(people.archivedAt), eq(people.status, 'active')];
    const search = query.q?.trim();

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

    if (query.type) {
      conditions.push(eq(people.personType, query.type));
    }

    if (query.group) {
      conditions.push(personInGroups([query.group], today));
    }

    if (!isContactAdministrator(actor)) {
      conditions.push(
        isContactGroupLeader(actor)
          ? personInGroups(leaderGroupIds(actor), today)
          : eq(people.id, actor.personId),
      );
    }

    const where = and(...conditions);
    const [totalRows, personRows] = await Promise.all([
      this.db.select({ value: count() }).from(people).where(where),
      this.db
        .select({
          id: people.id,
          displayName: people.displayName,
          personType: people.personType,
        })
        .from(people)
        .where(where)
        .orderBy(asc(people.pinyinFull), asc(people.displayName), asc(people.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);
    const personIds = personRows.map((person) => person.id);
    const [phoneRows, membershipRows] =
      personIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.db
              .select({ personId: personPhones.personId, phone: personPhones.phone })
              .from(personPhones)
              .where(inArray(personPhones.personId, personIds))
              .orderBy(desc(personPhones.isPrimary), asc(personPhones.id)),
            this.db
              .select({
                personId: groupMemberships.personId,
                groupId: groupMemberships.groupId,
              })
              .from(groupMemberships)
              .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
              .where(
                and(
                  inArray(groupMemberships.personId, personIds),
                  eq(groups.status, 'active'),
                  ...activeMembershipConditions(today),
                ),
              )
              .orderBy(asc(groupMemberships.groupId)),
          ]);
    const primaryPhones = new Map<UUID, string>();
    const personGroups = new Map<UUID, UUID[]>();

    for (const phone of phoneRows) {
      if (!primaryPhones.has(phone.personId)) {
        primaryPhones.set(phone.personId, phone.phone);
      }
    }

    for (const membership of membershipRows) {
      const groupIds = personGroups.get(membership.personId) ?? [];
      groupIds.push(membership.groupId);
      personGroups.set(membership.personId, groupIds);
    }

    const showFullPhone = isContactAdministrator(actor) || actor.roles.includes(Role.GroupLeader);
    const items = personRows.map<ContactListItemDto | MaskedContactListItemDto>((person) => {
      const primaryPhone = primaryPhones.get(person.id) ?? null;
      const common = {
        id: person.id,
        displayName: person.displayName,
        personType: person.personType as PersonType,
        groupIds: personGroups.get(person.id) ?? [],
      };

      return showFullPhone
        ? { ...common, primaryPhone }
        : {
            ...common,
            maskedPhone: primaryPhone ? (maskPhone(primaryPhone) as MaskedPhone) : null,
          };
    });
    const total = totalRows[0]?.value ?? 0;

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async create(actor: ContactActor, input: CreateContactRequestDto): Promise<ContactDetailDto> {
    const displayName = input.displayName.trim();
    const groupIds = [...new Set(input.groupIds ?? [])];
    const phones = normalizePhones(input.phones ?? []);

    if (!displayName) {
      throw contactHttpError(400, 'INVALID_DISPLAY_NAME', 'Display name is required');
    }

    if (!canCreateContact(actor, groupIds)) {
      throw contactHttpError(
        403,
        'CONTACT_CREATE_FORBIDDEN',
        'Contact cannot be created in these groups',
      );
    }

    const contactId = await this.db.transaction(async (transaction) => {
      const [created] = await transaction
        .insert(people)
        .values({
          displayName,
          gender: input.gender ?? null,
          personType: input.personType ?? PersonType.Member,
          ...getPinyinFields(displayName),
        })
        .returning({ id: people.id });

      if (!created) {
        throw contactHttpError(500, 'CONTACT_CREATE_FAILED', 'Contact could not be created');
      }

      // Establish the scoped relationship before inserting sensitive child rows. PostgreSQL RLS
      // uses this membership to authorize a group leader's phone/private/pastoral writes.
      if (groupIds.length > 0) {
        await transaction.insert(groupMemberships).values(
          groupIds.map((groupId) => ({
            groupId,
            personId: created.id,
          })),
        );
      }

      if (phones.length > 0) {
        await transaction.insert(personPhones).values(
          phones.map((phone) => ({
            ...(phone.id ? { id: phone.id } : {}),
            personId: created.id,
            phone: phone.phone,
            label: phone.label ?? null,
            isPrimary: phone.isPrimary ?? false,
          })),
        );
      }

      if (input.privateProfile) {
        await transaction.insert(personPrivate).values({
          personId: created.id,
          birthDate: input.privateProfile.birthDate ?? null,
          email: input.privateProfile.email?.trim() || null,
          address: input.privateProfile.address?.trim() || null,
          addressDetail: input.privateProfile.addressDetail?.trim() || null,
          photoKey: input.privateProfile.photoKey?.trim() || null,
        });
      }

      if (input.pastoralProfile) {
        await transaction.insert(pastoralProfiles).values({
          personId: created.id,
          baptismDate: input.pastoralProfile.baptismDate ?? null,
          salvationSummary: input.pastoralProfile.salvationSummary?.trim() || null,
          spiritualStatus: input.pastoralProfile.spiritualStatus?.trim() || null,
          notes: input.pastoralProfile.notes?.trim() || null,
        });
      }

      return created.id;
    });
    const created = await this.loadContactDetail(contactId);

    if (!created) {
      throw contactHttpError(500, 'CONTACT_CREATE_FAILED', 'Created contact could not be loaded');
    }

    return created;
  }

  async get(actor: ContactActor, id: UUID): Promise<ContactDetailResponseDto> {
    const contact = await this.loadContactDetail(id);

    if (!contact || !canReadContact(actor, contact.id, contact.groupIds)) {
      throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
    }

    if (isContactAdministrator(actor) || isContactGroupLeader(actor)) {
      return contact;
    }

    const masked: MaskedContactDetailDto = {
      id: contact.id,
      displayName: contact.displayName,
      gender: contact.gender,
      personType: contact.personType,
      status: contact.status,
      rowVersion: contact.rowVersion,
      groupIds: contact.groupIds,
      groups: contact.groups,
      maskedPhone: contact.primaryPhone ? (maskPhone(contact.primaryPhone) as MaskedPhone) : null,
    };

    return masked;
  }

  async update(
    actor: ContactActor,
    id: UUID,
    input: UpdateContactRequestDto,
  ): Promise<ContactDetailResponseDto> {
    const phones = input.phones ? normalizePhones(input.phones) : undefined;
    const requestedGroupIds = input.groupIds ? [...new Set(input.groupIds)] : undefined;

    if (input.displayName !== undefined && !input.displayName.trim()) {
      throw contactHttpError(400, 'INVALID_DISPLAY_NAME', 'Display name is required');
    }

    await this.db.transaction(async (transaction) => {
      const [current] = await transaction
        .select({ id: people.id, rowVersion: people.rowVersion })
        .from(people)
        .where(and(eq(people.id, id), isNull(people.archivedAt), eq(people.status, 'active')))
        .limit(1);

      if (!current) {
        throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }

      const today = new Date().toISOString().slice(0, 10);
      const membershipRows = await transaction
        .select({ groupId: groupMemberships.groupId })
        .from(groupMemberships)
        .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
        .where(
          and(
            eq(groupMemberships.personId, id),
            eq(groups.status, 'active'),
            ...activeMembershipConditions(today),
          ),
        );
      const currentGroupIds = membershipRows.map((membership) => membership.groupId);

      if (!canUpdateContact(actor, currentGroupIds)) {
        throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }

      if (current.rowVersion !== input.row_version) {
        throw contactHttpError(
          409,
          'ROW_VERSION_CONFLICT',
          'Contact was updated by another request',
        );
      }

      if (requestedGroupIds && !isContactAdministrator(actor)) {
        const allowedGroupIds = new Set(leaderGroupIds(actor));

        if (
          requestedGroupIds.length === 0 ||
          requestedGroupIds.some((groupId) => !allowedGroupIds.has(groupId))
        ) {
          throw contactHttpError(
            403,
            'CONTACT_GROUP_UPDATE_FORBIDDEN',
            'Contact groups are outside the leader scope',
          );
        }
      }

      const changes: {
        displayName?: string;
        gender?: string | null;
        personType?: string;
        pinyinFull?: string;
        pinyinInitials?: string;
        rowVersion: SQL;
        updatedAt: Date;
      } = {
        rowVersion: sql`${people.rowVersion} + 1`,
        updatedAt: new Date(),
      };

      if (input.displayName !== undefined) {
        changes.displayName = input.displayName.trim();
        Object.assign(changes, getPinyinFields(changes.displayName));
      }
      if (input.gender !== undefined) changes.gender = input.gender;
      if (input.personType !== undefined) changes.personType = input.personType;

      const [updated] = await transaction
        .update(people)
        .set(changes)
        .where(
          and(
            eq(people.id, id),
            eq(people.rowVersion, input.row_version),
            isNull(people.archivedAt),
          ),
        )
        .returning({ id: people.id });

      if (!updated) {
        throw contactHttpError(
          409,
          'ROW_VERSION_CONFLICT',
          'Contact was updated by another request',
        );
      }

      if (phones) {
        await transaction.delete(personPhones).where(eq(personPhones.personId, id));

        if (phones.length > 0) {
          await transaction.insert(personPhones).values(
            phones.map((phone) => ({
              ...(phone.id ? { id: phone.id } : {}),
              personId: id,
              phone: phone.phone,
              label: phone.label ?? null,
              isPrimary: phone.isPrimary ?? false,
            })),
          );
        }
      }

      if (input.privateProfile === null) {
        await transaction.delete(personPrivate).where(eq(personPrivate.personId, id));
      } else if (input.privateProfile !== undefined) {
        const values: typeof personPrivate.$inferInsert = { personId: id };
        const profileChanges: Partial<typeof personPrivate.$inferInsert> = {};
        const profile = input.privateProfile;

        if (profile.birthDate !== undefined) {
          values.birthDate = profile.birthDate;
          profileChanges.birthDate = profile.birthDate;
        }
        if (profile.email !== undefined) {
          values.email = normalizeNullableText(profile.email);
          profileChanges.email = values.email;
        }
        if (profile.address !== undefined) {
          values.address = normalizeNullableText(profile.address);
          profileChanges.address = values.address;
        }
        if (profile.addressDetail !== undefined) {
          values.addressDetail = normalizeNullableText(profile.addressDetail);
          profileChanges.addressDetail = values.addressDetail;
        }
        if (profile.photoKey !== undefined) {
          values.photoKey = normalizeNullableText(profile.photoKey);
          profileChanges.photoKey = values.photoKey;
        }

        const insert = transaction.insert(personPrivate).values(values);
        if (Object.keys(profileChanges).length === 0) {
          await insert.onConflictDoNothing({ target: personPrivate.personId });
        } else {
          await insert.onConflictDoUpdate({
            target: personPrivate.personId,
            set: profileChanges,
          });
        }
      }

      if (input.pastoralProfile === null) {
        await transaction.delete(pastoralProfiles).where(eq(pastoralProfiles.personId, id));
      } else if (input.pastoralProfile !== undefined) {
        const values: typeof pastoralProfiles.$inferInsert = { personId: id };
        const profileChanges: Partial<typeof pastoralProfiles.$inferInsert> = {};
        const profile = input.pastoralProfile;

        if (profile.baptismDate !== undefined) {
          values.baptismDate = profile.baptismDate;
          profileChanges.baptismDate = profile.baptismDate;
        }
        if (profile.salvationSummary !== undefined) {
          values.salvationSummary = normalizeNullableText(profile.salvationSummary);
          profileChanges.salvationSummary = values.salvationSummary;
        }
        if (profile.spiritualStatus !== undefined) {
          values.spiritualStatus = normalizeNullableText(profile.spiritualStatus);
          profileChanges.spiritualStatus = values.spiritualStatus;
        }
        if (profile.notes !== undefined) {
          values.notes = normalizeNullableText(profile.notes);
          profileChanges.notes = values.notes;
        }

        const insert = transaction.insert(pastoralProfiles).values(values);
        if (Object.keys(profileChanges).length === 0) {
          await insert.onConflictDoNothing({ target: pastoralProfiles.personId });
        } else {
          await insert.onConflictDoUpdate({
            target: pastoralProfiles.personId,
            set: profileChanges,
          });
        }
      }

      if (requestedGroupIds) {
        if (isContactAdministrator(actor)) {
          await transaction.delete(groupMemberships).where(eq(groupMemberships.personId, id));
        } else {
          await transaction
            .delete(groupMemberships)
            .where(
              and(
                eq(groupMemberships.personId, id),
                inArray(groupMemberships.groupId, leaderGroupIds(actor)),
              ),
            );
        }

        if (requestedGroupIds.length > 0) {
          await transaction
            .insert(groupMemberships)
            .values(requestedGroupIds.map((groupId) => ({ groupId, personId: id })));
        }
      }
    });

    return this.get(actor, id);
  }

  async archive(actor: ContactActor, id: UUID): Promise<void> {
    if (!isContactAdministrator(actor)) {
      throw contactHttpError(403, 'CONTACT_ARCHIVE_FORBIDDEN', 'Contact cannot be archived');
    }

    const [archived] = await this.db
      .update(people)
      .set({
        archivedAt: new Date(),
        updatedAt: new Date(),
        rowVersion: sql`${people.rowVersion} + 1`,
      })
      .where(and(eq(people.id, id), isNull(people.archivedAt)))
      .returning({ id: people.id });

    if (!archived) {
      throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
    }
  }

  async reveal(
    actor: ContactActor,
    id: UUID,
    input: ContactRevealRequestDto,
    ip: string,
  ): Promise<ContactRevealResponseDto> {
    return this.db.transaction(async (transaction) => {
      const [contact] = await transaction
        .select({ id: people.id })
        .from(people)
        .where(and(eq(people.id, id), isNull(people.archivedAt), eq(people.status, 'active')))
        .limit(1);

      if (!contact) {
        throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }

      const today = new Date().toISOString().slice(0, 10);
      const membershipRows = await transaction
        .select({ groupId: groupMemberships.groupId })
        .from(groupMemberships)
        .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
        .where(
          and(
            eq(groupMemberships.personId, id),
            eq(groups.status, 'active'),
            ...activeMembershipConditions(today),
          ),
        );

      if (
        !canReadContact(
          actor,
          id,
          membershipRows.map((membership) => membership.groupId),
        )
      ) {
        throw contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }

      let value: string | null;

      if (input.field === 'phone') {
        const [phone] = await transaction
          .select({ value: personPhones.phone })
          .from(personPhones)
          .where(eq(personPhones.personId, id))
          .orderBy(desc(personPhones.isPrimary), asc(personPhones.id))
          .limit(1);
        value = phone?.value ?? null;
      } else {
        const [privateProfile] = await transaction
          .select({
            birthDate: personPrivate.birthDate,
            email: personPrivate.email,
            address: personPrivate.address,
            addressDetail: personPrivate.addressDetail,
          })
          .from(personPrivate)
          .where(eq(personPrivate.personId, id))
          .limit(1);
        value = privateProfile?.[input.field] ?? null;
      }

      const [audit] = await transaction
        .insert(auditEvents)
        .values({
          actorUserId: actor.userId,
          action: 'contact.reveal',
          entity: 'person',
          entityId: id,
          field: input.field,
          ip,
        })
        .returning({ id: auditEvents.id, createdAt: auditEvents.createdAt });

      if (!audit) {
        throw contactHttpError(500, 'AUDIT_WRITE_FAILED', 'Reveal audit could not be recorded');
      }

      return {
        field: input.field,
        value,
        audit: {
          auditEventId: audit.id,
          contactId: id,
          field: input.field,
          recordedAt: audit.createdAt.toISOString(),
        },
      };
    });
  }

  private async loadContactDetail(id: UUID): Promise<ContactDetailDto | null> {
    const [person] = await this.db
      .select()
      .from(people)
      .where(and(eq(people.id, id), isNull(people.archivedAt), eq(people.status, 'active')))
      .limit(1);

    if (!person) {
      return null;
    }

    const today = new Date().toISOString().slice(0, 10);
    const [phones, privateRows, pastoralRows, groupRows] = await Promise.all([
      this.db
        .select({
          id: personPhones.id,
          phone: personPhones.phone,
          label: personPhones.label,
          isPrimary: personPhones.isPrimary,
        })
        .from(personPhones)
        .where(eq(personPhones.personId, id))
        .orderBy(desc(personPhones.isPrimary), asc(personPhones.id)),
      this.db.select().from(personPrivate).where(eq(personPrivate.personId, id)).limit(1),
      this.db.select().from(pastoralProfiles).where(eq(pastoralProfiles.personId, id)).limit(1),
      this.db
        .select({ id: groups.id, name: groups.name })
        .from(groupMemberships)
        .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
        .where(
          and(
            eq(groupMemberships.personId, id),
            eq(groups.status, 'active'),
            ...activeMembershipConditions(today),
          ),
        )
        .orderBy(asc(groups.name), asc(groups.id)),
    ]);
    const privateProfile = privateRows[0];
    const pastoralProfile = pastoralRows[0];

    return {
      id: person.id,
      displayName: person.displayName,
      gender: person.gender,
      personType: person.personType as PersonType,
      status: person.status,
      rowVersion: person.rowVersion,
      primaryPhone: phones.find((phone) => phone.isPrimary)?.phone ?? phones[0]?.phone ?? null,
      phones,
      privateProfile: privateProfile
        ? {
            birthDate: privateProfile.birthDate,
            email: privateProfile.email,
            address: privateProfile.address,
            addressDetail: privateProfile.addressDetail,
            photoKey: privateProfile.photoKey,
          }
        : null,
      pastoralProfile: pastoralProfile
        ? {
            baptismDate: pastoralProfile.baptismDate,
            salvationSummary: pastoralProfile.salvationSummary,
            spiritualStatus: pastoralProfile.spiritualStatus,
            notes: pastoralProfile.notes,
          }
        : null,
      groupIds: groupRows.map((group) => group.id),
      groups: groupRows,
    };
  }
}

export class LazyDatabaseContactsService implements ContactsService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseContactsService | null = null;

  list(actor: ContactActor, query: ContactListQueryDto): Promise<ContactListResponseDto> {
    return this.getService().list(actor, query);
  }

  create(actor: ContactActor, input: CreateContactRequestDto): Promise<ContactDetailDto> {
    return this.getService().create(actor, input);
  }

  get(actor: ContactActor, id: UUID): Promise<ContactDetailResponseDto> {
    return this.getService().get(actor, id);
  }

  update(
    actor: ContactActor,
    id: UUID,
    input: UpdateContactRequestDto,
  ): Promise<ContactDetailResponseDto> {
    return this.getService().update(actor, id, input);
  }

  archive(actor: ContactActor, id: UUID): Promise<void> {
    return this.getService().archive(actor, id);
  }

  reveal(
    actor: ContactActor,
    id: UUID,
    input: ContactRevealRequestDto,
    ip: string,
  ): Promise<ContactRevealResponseDto> {
    return this.getService().reveal(actor, id, input, ip);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseContactsService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseContactsService(this.connection.db);
    }

    return this.service;
  }
}
