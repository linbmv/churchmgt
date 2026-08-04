export const GroupKind = {
  District: 'district',
  Serving: 'serving',
  Gospel: 'gospel',
  Other: 'other',
} as const;

export type GroupKind = (typeof GroupKind)[keyof typeof GroupKind];
