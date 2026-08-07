export const PRAYER_VISIBILITIES = ['all','group','workers'] as const;
export type PrayerVisibility = typeof PRAYER_VISIBILITIES[number];
