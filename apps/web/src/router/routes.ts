import type { RouteRecordRaw } from 'vue-router';

import { desktopFollowupRoutes } from '@/views/desktop/followup/routes';
import { desktopPrayerRoutes } from '@/views/desktop/prayer/routes';
import { mobilePrayerRoutes } from '@/views/mobile/prayer/routes';

export const mobileRoutes: RouteRecordRaw = {
  path: '/m',
  component: () => import('@/views/mobile/MobileLayout.vue'),
  redirect: { name: 'mobile-login' },
  meta: { device: 'mobile' },
  children: [
    {
      path: 'login',
      name: 'mobile-login',
      component: () => import('@/views/mobile/MobileLoginView.vue'),
      meta: { page: 'login', public: true },
    },
    {
      path: 'mfa-challenge',
      name: 'mobile-mfa-challenge',
      component: () => import('@/views/mobile/mfa/MobileMfaChallengeView.vue'),
      meta: { page: 'mfa-challenge', public: true },
    },
    {
      path: 'mfa-setup',
      name: 'mobile-mfa-setup',
      component: () => import('@/views/mobile/mfa/MobileMfaSetupView.vue'),
      meta: { page: 'mfa-setup', requiresAuth: true },
    },
    {
      path: 'change-password',
      name: 'mobile-change-password',
      component: () => import('@/views/mobile/MobileChangePasswordView.vue'),
      meta: { page: 'change-password', requiresAuth: true },
    },
    {
      path: 'home',
      name: 'mobile-home',
      component: () => import('@/views/mobile/MobileHomeView.vue'),
      meta: { page: 'home', requiresAuth: true },
    },
    {
      path: 'contacts',
      name: 'mobile-contacts',
      component: () => import('@/views/mobile/contacts/MobileContactListView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'contacts/:id',
      name: 'mobile-contact-detail',
      component: () => import('@/views/mobile/contacts/MobileContactDetailView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'contacts/new',
      name: 'mobile-contact-create',
      component: () => import('@/views/mobile/contacts/MobileContactFormView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'contacts/:id/edit',
      name: 'mobile-contact-edit',
      component: () => import('@/views/mobile/contacts/MobileContactFormView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings',
      name: 'mobile-meetings',
      component: () => import('@/views/mobile/meetings/MobileMeetingListView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id/check-in',
      name: 'mobile-meeting-check-in',
      component: () => import('@/views/mobile/meetings/MobileMeetingCheckInView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id/scan',
      name: 'mobile-meeting-qr-scan',
      component: () => import('@/views/mobile/meetings/MobileMeetingQrScanView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id/my-qr',
      name: 'mobile-meeting-my-qr',
      component: () => import('@/views/mobile/meetings/MobileMeetingMyQrView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id/gospel',
      name: 'mobile-gospel-check-in',
      component: () => import('@/views/mobile/meetings/MobileGospelCheckInView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id',
      name: 'mobile-meeting-detail',
      component: () => import('@/views/mobile/meetings/MobileMeetingDetailView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'visits/new',
      name: 'mobile-visit-create',
      component: () => import('@/views/mobile/visits/MobileVisitFormView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'visits',
      name: 'mobile-visits',
      component: () => import('@/views/mobile/visits/MobileVisitsWorkbenchView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'schedules',
      name: 'mobile-schedules',
      component: () => import('@/views/mobile/schedules/MobileSchedulesView.vue'),
      meta: { requiresAuth: true },
    },
    ...mobilePrayerRoutes,
    {
      path: 'resources',
      name: 'mobile-resources',
      component: () => import('@/views/mobile/resources/MobileResourcesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'notify',
      name: 'mobile-notify',
      component: () => import('@/views/mobile/notify/MobileNotifyView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'settings',
      name: 'mobile-settings',
      component: () => import('@/views/mobile/settings/MobileSettingsView.vue'),
      meta: { requiresAuth: true },
    },
  ],
};

export const desktopRoutes: RouteRecordRaw = {
  path: '/pc',
  component: () => import('@/views/desktop/DesktopLayout.vue'),
  redirect: { name: 'desktop-login' },
  meta: { device: 'desktop' },
  children: [
    {
      path: 'login',
      name: 'desktop-login',
      component: () => import('@/views/desktop/DesktopLoginView.vue'),
      meta: { page: 'login', public: true },
    },
    {
      path: 'mfa-challenge',
      name: 'desktop-mfa-challenge',
      component: () => import('@/views/desktop/mfa/DesktopMfaChallengeView.vue'),
      meta: { page: 'mfa-challenge', public: true },
    },
    {
      path: 'mfa-setup',
      name: 'desktop-mfa-setup',
      component: () => import('@/views/desktop/mfa/DesktopMfaSetupView.vue'),
      meta: { page: 'mfa-setup', requiresAuth: true },
    },
    {
      path: 'change-password',
      name: 'desktop-change-password',
      component: () => import('@/views/desktop/DesktopChangePasswordView.vue'),
      meta: { page: 'change-password', requiresAuth: true },
    },
    {
      path: 'home',
      name: 'desktop-home',
      component: () => import('@/views/desktop/DesktopHomeView.vue'),
      meta: { page: 'home', requiresAuth: true },
    },
    {
      path: 'contacts',
      name: 'desktop-contacts',
      component: () => import('@/views/desktop/contacts/DesktopContactsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'contacts/:id',
      name: 'desktop-contact-detail',
      component: () => import('@/views/desktop/stats/DesktopPersonalAttendanceView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'groups',
      name: 'desktop-groups',
      component: () => import('@/views/desktop/groups/DesktopGroupsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'family/:id?',
      name: 'desktop-family',
      component: () => import('@/views/desktop/family/DesktopFamilyGraphView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings',
      name: 'desktop-meetings',
      component: () => import('@/views/desktop/meetings/DesktopMeetingsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/series',
      name: 'desktop-meeting-series',
      component: () => import('@/views/desktop/meetings/DesktopMeetingSeriesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/history',
      name: 'desktop-meeting-history',
      component: () => import('@/views/desktop/meetings/DesktopMeetingHistoryView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'meetings/:id',
      name: 'desktop-meeting-detail',
      component: () => import('@/views/desktop/meetings/DesktopMeetingDetailView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'schedules',
      name: 'desktop-schedules',
      component: () => import('@/views/desktop/schedules/DesktopSchedulesView.vue'),
      meta: { requiresAuth: true, requiredRoles: ['super_admin', 'admin', 'group_leader'] },
    },
    ...desktopPrayerRoutes,
    ...desktopFollowupRoutes,
    {
      path: 'visits',
      name: 'desktop-visits',
      component: () => import('@/views/desktop/visits/DesktopVisitsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'resources',
      name: 'desktop-resources',
      component: () => import('@/views/desktop/resources/DesktopResourcesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'stats',
      name: 'desktop-stats',
      component: () => import('@/views/desktop/stats/DesktopStatsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'settings',
      name: 'desktop-settings',
      component: () => import('@/views/desktop/DesktopSecuritySettingsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: 'system/trash',
      name: 'desktop-system-trash',
      component: () => import('@/views/desktop/system/DesktopTrashView.vue'),
      meta: { requiresAuth: true, requiredRoles: ['super_admin', 'admin'] },
    },
    {
      path: 'system/audit',
      name: 'desktop-system-audit',
      component: () => import('@/views/desktop/system/DesktopAuditView.vue'),
      meta: { requiresAuth: true, requiredRoles: ['super_admin'], superAdminOnly: true },
    },
    {
      path: 'system/backup',
      name: 'desktop-system-backup',
      component: () => import('@/views/desktop/system/DesktopBackupView.vue'),
      meta: { requiresAuth: true, requiredRoles: ['super_admin'], superAdminOnly: true },
    },
  ],
};
