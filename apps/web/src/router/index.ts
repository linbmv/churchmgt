import { createRouter, createWebHistory } from 'vue-router';

import { pinia } from '@/stores';
import { useAuthStore } from '@/stores/auth';

import { getDeviceKind, getDeviceRouteName, startDeviceRouteSync } from './device';
import { desktopRoutes, mobileRoutes } from './routes';

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: () => ({ name: getDeviceRouteName(getDeviceKind(), 'login') }),
    },
    mobileRoutes,
    desktopRoutes,
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach((to) => {
  const expectedDevice = getDeviceKind();
  const authStore = useAuthStore(pinia);

  if (to.meta.device && to.meta.device !== expectedDevice && to.meta.page) {
    return {
      name: getDeviceRouteName(expectedDevice, to.meta.page),
      query: to.query,
      hash: to.hash,
      replace: true,
    };
  }

  if (to.meta.page === 'login' && authStore.isAuthenticated) {
    return {
      name: getDeviceRouteName(
        expectedDevice,
        authStore.mustChangePassword ? 'change-password' : 'home',
      ),
      replace: true,
    };
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return { name: getDeviceRouteName(expectedDevice, 'login'), replace: true };
  }

  if (
    authStore.isAuthenticated &&
    authStore.mustChangePassword &&
    to.meta.page !== 'change-password'
  ) {
    return { name: getDeviceRouteName(expectedDevice, 'change-password'), replace: true };
  }

  if (
    authStore.isAuthenticated &&
    !authStore.mustChangePassword &&
    to.meta.page === 'change-password'
  ) {
    return { name: getDeviceRouteName(expectedDevice, 'home'), replace: true };
  }

  return true;
});

export { startDeviceRouteSync };
