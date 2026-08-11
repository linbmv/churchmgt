import type { Router } from 'vue-router';

export type DeviceKind = 'mobile' | 'desktop';
export type DevicePage = 'login' | 'mfa-challenge' | 'change-password' | 'mfa-setup' | 'home';

const MOBILE_MAX_WIDTH = 767;
const MOBILE_USER_AGENT =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

export function getDeviceKind(): DeviceKind {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop';
  }

  return window.innerWidth <= MOBILE_MAX_WIDTH || MOBILE_USER_AGENT.test(navigator.userAgent)
    ? 'mobile'
    : 'desktop';
}

export function getDeviceRouteName(device: DeviceKind, page: DevicePage): string {
  return `${device}-${page}`;
}

export function startDeviceRouteSync(router: Router): void {
  let activeDevice = getDeviceKind();

  window.addEventListener(
    'resize',
    () => {
      const nextDevice = getDeviceKind();
      const currentRoute = router.currentRoute.value;
      const page = currentRoute.meta.page;

      if (nextDevice === activeDevice || !page) {
        return;
      }

      activeDevice = nextDevice;
      void router.replace({
        name: getDeviceRouteName(nextDevice, page),
        query: currentRoute.query,
        hash: currentRoute.hash,
      });
    },
    { passive: true },
  );
}
