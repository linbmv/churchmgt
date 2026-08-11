import type { RouteRecordRaw } from 'vue-router';

export const desktopPrayerArchiveRoute: RouteRecordRaw = {
  path: 'prayer',
  name: 'desktop-prayer',
  component: () => import('./DesktopPrayerArchiveView.vue'),
  meta: { requiresAuth: true, requiredRoles: ['super_admin', 'admin', 'group_leader'] },
};

export const desktopPrayerRoutes: RouteRecordRaw[] = [desktopPrayerArchiveRoute];
