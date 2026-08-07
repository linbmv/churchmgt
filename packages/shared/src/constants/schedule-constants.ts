export const SERVICE_TYPES = ['sunday_morning','friday_prayer','special'] as const;
export type ServiceType = typeof SERVICE_TYPES[number];

export const SWAP_STATUSES = ['pending','approved','rejected'] as const;
export type SwapStatus = typeof SWAP_STATUSES[number];

export const SCHEDULE_STATUSES = ['pending','confirmed','swapped'] as const;
export type ScheduleStatus = typeof SCHEDULE_STATUSES[number];
