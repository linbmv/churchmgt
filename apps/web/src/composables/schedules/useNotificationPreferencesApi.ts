import type { UpdateNotificationPrefsDto } from '@pacams/shared';

import { apiClient } from '@/api/client';

import type { NotificationPreferencesDto } from './types';

export const notificationPreferencesApi = {
  get(): Promise<NotificationPreferencesDto> {
    return apiClient.get<NotificationPreferencesDto>('/notify/preferences');
  },

  update(input: UpdateNotificationPrefsDto): Promise<NotificationPreferencesDto> {
    return apiClient.patch<NotificationPreferencesDto>('/notify/preferences', input);
  },
};

export function useNotificationPreferencesApi() {
  return notificationPreferencesApi;
}
