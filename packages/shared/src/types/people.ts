import type { PersonType } from '../constants';
import type { ISODate, ISODateTime, UUID } from './common';

export interface Person {
  id: UUID;
  displayName: string;
  gender: string | null;
  personType: PersonType;
  pinyinFull: string | null;
  pinyinInitials: string | null;
  status: string;
  archivedAt: ISODateTime | null;
  rowVersion: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface PersonPrivate {
  personId: UUID;
  birthDate: ISODate | null;
  email: string | null;
  address: string | null;
  addressDetail: string | null;
  photoKey: string | null;
}

export interface PersonPhone {
  id: UUID;
  personId: UUID;
  phone: string;
  label: string | null;
  isPrimary: boolean;
}

export interface PastoralProfile {
  personId: UUID;
  baptismDate: ISODate | null;
  salvationSummary: string | null;
  spiritualStatus: string | null;
  notes: string | null;
}
