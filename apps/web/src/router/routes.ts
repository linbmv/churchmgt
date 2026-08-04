import type { RouteRecordRaw } from 'vue-router';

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
      path: 'groups',
      name: 'desktop-groups',
      component: () => import('@/views/desktop/groups/DesktopGroupsView.vue'),
      meta: { requiresAuth: true },
    },
  ],
};
