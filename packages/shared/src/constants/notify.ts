export const ReminderType = {
  Birthday: 'birthday',
  Absence: 'absence',
  Meeting24h: 'meeting_24h',
} as const;

export type ReminderType = (typeof ReminderType)[keyof typeof ReminderType];

export const BIRTHDAY_REMINDER_LEAD_DAYS = 3;
export const ABSENCE_REMINDER_THRESHOLD = 2;
export const MEETING_REMINDER_LEAD_HOURS = 24;
export const TRASH_RETENTION_DAYS = 30;
