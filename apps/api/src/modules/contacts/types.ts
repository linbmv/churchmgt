import type {
  ContactDetailDto,
  ContactDetailResponseDto,
  ContactListQueryDto,
  ContactListResponseDto,
  ContactRevealRequestDto,
  ContactRevealResponseDto,
  CreateContactRequestDto,
  Role,
  UpdateContactRequestDto,
  UUID,
} from '@pacams/shared';

export interface ContactActor {
  userId: UUID;
  personId: UUID;
  roles: readonly Role[];
  assignments: readonly {
    role: Role;
    scopeType: string | null;
    scopeId: UUID | null;
  }[];
}

export interface ContactsService {
  list(actor: ContactActor, query: ContactListQueryDto): Promise<ContactListResponseDto>;
  create(actor: ContactActor, input: CreateContactRequestDto): Promise<ContactDetailDto>;
  get(actor: ContactActor, id: UUID): Promise<ContactDetailResponseDto>;
  update(
    actor: ContactActor,
    id: UUID,
    input: UpdateContactRequestDto,
  ): Promise<ContactDetailResponseDto>;
  archive(actor: ContactActor, id: UUID): Promise<void>;
  reveal(
    actor: ContactActor,
    id: UUID,
    input: ContactRevealRequestDto,
    ip: string,
  ): Promise<ContactRevealResponseDto>;
}
