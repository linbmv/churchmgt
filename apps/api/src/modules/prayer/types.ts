import type {
  CreatePrayerItemDto,
  ISODateTime,
  PrayerVisibility,
  Role,
  UpdatePrayerItemDto,
  UUID,
} from '@pacams/shared';

export interface PrayerActor {
  userId: UUID;
  personId: UUID;
  roles: readonly Role[];
}

export interface PrayerUpdateDto {
  id: UUID;
  prayerId: UUID;
  authorId: UUID | null;
  authorName: string | null;
  content: string;
  createdAt: ISODateTime;
}

export interface PrayerItemDto {
  id: UUID;
  authorId: UUID | null;
  authorName: string | null;
  title: string;
  content: string | null;
  visibility: PrayerVisibility;
  isAnswered: boolean;
  answeredAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  updates: PrayerUpdateDto[];
}

export interface PrayerService {
  list(actor: PrayerActor): Promise<PrayerItemDto[]>;
  create(actor: PrayerActor, input: CreatePrayerItemDto): Promise<PrayerItemDto>;
  update(actor: PrayerActor, id: UUID, input: UpdatePrayerItemDto): Promise<PrayerItemDto>;
  markAnswered(actor: PrayerActor, id: UUID): Promise<PrayerItemDto>;
  remove(actor: PrayerActor, id: UUID): Promise<void>;
  addUpdate(actor: PrayerActor, prayerId: UUID, content: string): Promise<PrayerUpdateDto>;
}
