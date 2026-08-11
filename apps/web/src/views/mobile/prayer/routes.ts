import type { RouteRecordRaw } from 'vue-router';

export const mobilePrayerRoute: RouteRecordRaw = {
  path: 'prayer',
  name: 'mobile-prayer',
  component: () => import('./MobilePrayerWallView.vue'),
  meta: { requiresAuth: true },
};

export const mobilePrayerRoutes: RouteRecordRaw[] = [mobilePrayerRoute];
