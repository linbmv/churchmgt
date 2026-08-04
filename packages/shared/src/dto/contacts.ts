import type { PersonType } from '../constants';
import type { ISODate, ISODateTime, UUID } from '../types';

export type MaskedPhone = `${string}****${string}`;

export interface ContactListQueryDto {
  q?: string;
  group?: UUID;
  type?: PersonType;
  page?: number;
  pageSize?: number;
}

export interface ContactListItemDto {
  id: UUID;
  displayName: string;
  personType: PersonType;
  primaryPhone: string | null;
  groupIds: UUID[];
}

export type MaskedContactListItemDto = Omit<ContactListItemDto, 'primaryPhone'> & {
  maskedPhone: MaskedPhone | null;
};

export interface PaginationDto {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ContactListResponseDto<TItem = ContactListItemDto | MaskedContactListItemDto> {
  items: TItem[];
  pagination: PaginationDto;
}

export interface ContactPhoneDto {
  id: UUID;
  phone: string;
  label: string | null;
  isPrimary: boolean;
}

export interface ContactPrivateDto {
  birthDate: ISODate | null;
  email: string | null;
  address: string | null;
  addressDetail: string | null;
  photoKey: string | null;
}

export interface ContactPastoralProfileDto {
  baptismDate: ISODate | null;
  salvationSummary: string | null;
  spiritualStatus: string | null;
  notes: string | null;
}

export interface ContactGroupDto {
  id: UUID;
  name: string;
}

export interface ContactDetailDto extends ContactListItemDto {
  gender: string | null;
  status: string;
  rowVersion: number;
  phones: ContactPhoneDto[];
  privateProfile: ContactPrivateDto | null;
  pastoralProfile: ContactPastoralProfileDto | null;
  groups: ContactGroupDto[];
}

export type MaskedContactDetailDto = Omit<
  ContactDetailDto,
  'primaryPhone' | 'phones' | 'privateProfile' | 'pastoralProfile'
> & {
  maskedPhone: MaskedPhone | null;
};

export type ContactDetailResponseDto = ContactDetailDto | MaskedContactDetailDto;

export interface ContactPhoneInputDto {
  id?: UUID;
  phone: string;
  label?: string | null;
  isPrimary?: boolean;
}

export interface ContactPrivateInputDto {
  birthDate?: ISODate | null;
  email?: string | null;
  address?: string | null;
  addressDetail?: string | null;
  photoKey?: string | null;
}

export interface ContactPastoralProfileInputDto {
  baptismDate?: ISODate | null;
  salvationSummary?: string | null;
  spiritualStatus?: string | null;
  notes?: string | null;
}

export interface CreateContactRequestDto {
  displayName: string;
  gender?: string | null;
  personType?: PersonType;
  phones?: ContactPhoneInputDto[];
  privateProfile?: ContactPrivateInputDto | null;
  pastoralProfile?: ContactPastoralProfileInputDto | null;
  groupIds?: UUID[];
}

export interface UpdateContactRequestDto {
  row_version: number;
  displayName?: string;
  gender?: string | null;
  personType?: PersonType;
  phones?: ContactPhoneInputDto[];
  privateProfile?: ContactPrivateInputDto | null;
  pastoralProfile?: ContactPastoralProfileInputDto | null;
  groupIds?: UUID[];
}

export type EditContactRequestDto = UpdateContactRequestDto;

export type ContactRevealField = 'phone' | 'birthDate' | 'email' | 'address' | 'addressDetail';

export interface ContactRevealRequestDto {
  field: ContactRevealField;
  reason?: string;
}

export interface ContactRevealAuditReceiptDto {
  auditEventId: UUID;
  contactId: UUID;
  field: ContactRevealField;
  recordedAt: ISODateTime;
}

export interface ContactRevealResponseDto {
  field: ContactRevealField;
  value: string | null;
  audit: ContactRevealAuditReceiptDto;
}
