import type { PrayerVisibility } from '../constants/prayer-constants';

export interface CreatePrayerItemDto {
  title: string;
  content?: string;
  visibility?: PrayerVisibility;
}

export interface UpdatePrayerItemDto {
  title?: string;
  content?: string;
  visibility?: PrayerVisibility;
  isAnswered?: boolean;
}

export interface CreatePrayerUpdateDto {
  prayerId: string;
  content: string;
}
