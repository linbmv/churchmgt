export const MeetingType = {
  Sunday: 'sunday',
  Prayer: 'prayer',
  SmallGroup: 'small_group',
  Gospel: 'gospel',
  Special: 'special',
} as const;

export type MeetingType = (typeof MeetingType)[keyof typeof MeetingType];

export const RosterMode = {
  All: 'all',
  Groups: 'groups',
  InviteList: 'invite_list',
  Open: 'open',
} as const;

export type RosterMode = (typeof RosterMode)[keyof typeof RosterMode];

export const AttendanceStatus = {
  Present: 'present',
  Absent: 'absent',
  Leave: 'leave',
} as const;

export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const AttendanceMethod = {
  Qr: 'qr',
  RollCall: 'roll_call',
  Self: 'self',
  Proxy: 'proxy',
  QuickRegistration: 'quick_reg',
} as const;

export type AttendanceMethod = (typeof AttendanceMethod)[keyof typeof AttendanceMethod];

export const MEETING_SERIES_GENERATION_WEEKS = 8;
export const MEETING_QR_TOKEN_TTL_SECONDS = 60;
