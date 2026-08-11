import type { RouteRecordRaw } from 'vue-router';

export const desktopFollowupRoute: RouteRecordRaw = {
  path: 'followup',
  name: 'desktop-followup',
  component: () => import('./DesktopFollowupKanbanView.vue'),
  meta: { requiresAuth: true, requiredRoles: ['super_admin', 'admin', 'group_leader'] },
};

export const desktopFollowupRoutes: RouteRecordRaw[] = [desktopFollowupRoute];
