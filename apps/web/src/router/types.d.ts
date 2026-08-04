import type { DeviceKind, DevicePage } from './device';

declare module 'vue-router' {
  interface RouteMeta {
    device?: DeviceKind;
    page?: DevicePage;
    public?: boolean;
    requiresAuth?: boolean;
  }
}

export {};
