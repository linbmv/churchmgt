export interface UpdateNotificationPrefsDto {
  emailEnabled?: boolean;
  scheduleReminderDays?: number;
}

export interface NotificationLogDto {
  id: string;
  userId?: string;
  channel: string;
  type: string;
  payload?: unknown;
  status: string;
  errorMsg?: string;
  sentAt?: string;
  createdAt: string;
}
