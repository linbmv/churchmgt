import type { PersonType } from '../constants';
import type { ISODate, UUID } from '../types';

export type MaskedPhone = `${string}****${string}`;

export interface ContactListQueryDto {
  q?: string;
  group?: UUID;
  type?: PersonType;
  page?: number;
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
