export const Role = {
  SuperAdmin: 'super_admin',
  Admin: 'admin',
  GroupLeader: 'group_leader',
  Member: 'member',
} as const;

export type Role = (typeof Role)[keyof typeof Role];
