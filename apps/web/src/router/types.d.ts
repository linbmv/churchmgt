import type { Role } from '@pacams/shared';

import type { DeviceKind, DevicePage } from './device';

declare module 'vue-router' {
  interface RouteMeta {
    device?: DeviceKind;
    page?: DevicePage;
    public?: boolean;
    requiresAuth?: boolean;
    requiredRoles?: Role[];
    superAdminOnly?: boolean;
  }
}

export {};
