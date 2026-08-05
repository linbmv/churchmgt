import type { AttendanceMethod, AttendanceStatus } from '@pacams/shared';

import { toIsoDate } from '@/composables/meetings';

export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: '已出席',
  absent: '未出席',
  leave: '请假',
};

export const attendanceStatusColors: Record<AttendanceStatus, string> = {
  present: 'green',
  absent: 'red',
  leave: 'gold',
};

export const attendanceMethodLabels: Record<AttendanceMethod, string> = {
  qr: '扫码签到',
  roll_call: '点名签到',
  self: '自主签到',
  proxy: '代签',
  quick_reg: '快速登记',
};

export const weekdayLabels = [
  '星期日',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
] as const;

interface DayjsLike {
  format: (template: string) => string;
}

function isDayjsLike(value: unknown): value is DayjsLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { format?: unknown }).format === 'function'
  );
}

export function toDateKey(value: unknown): string {
  if (isDayjsLike(value)) return value.format('YYYY-MM-DD');
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return toIsoDate(value);
  return '';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateTimeMinute(value: string | null | undefined): string {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function combineDateTime(date: string, time: string): string {
  return new Date(`${date}T${time || '00:00'}:00`).toISOString();
}

export function splitDateTime(iso: string): { date: string; time: string } {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return { date: '', time: '' };
  return {
    date: toIsoDate(value),
    time: `${pad(value.getHours())}:${pad(value.getMinutes())}`,
  };
}

export function maskPhoneText(phone: string | null): string {
  if (!phone) return '暂无电话';
  const normalized = phone.replace(/\s+/g, '');
  if (normalized.includes('****')) return normalized;
  if (normalized.length < 7) return '****';
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function downloadCsv(fileName: string, headers: string[], rows: string[][]): void {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  const blob = new Blob(['\ufeff', lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
