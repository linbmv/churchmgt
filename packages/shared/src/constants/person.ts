export const PersonType = {
  Member: 'member',
  GospelFriend: 'gospel_friend',
} as const;

export type PersonType = (typeof PersonType)[keyof typeof PersonType];
