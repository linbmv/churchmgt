import type { ScheduleRangeQuery } from './types';

function localDateFromIso(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

export function toIsoDate(value: Date): string {
  return [value.getFullYear(), value.getMonth() + 1, value.getDate()]
    .map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, '0')))
    .join('-');
}

export function addDays(value: Date, days: number): Date {
  const result = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

export function startOfWeek(value: Date = new Date()): Date {
  const day = value.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const result = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  result.setDate(result.getDate() + mondayOffset);
  return result;
}

export function weekRange(weekStart: Date): ScheduleRangeQuery {
  const start = startOfWeek(weekStart);
  return { from: toIsoDate(start), to: toIsoDate(addDays(start, 6)) };
}

export function shiftWeek(weekStart: Date, amount: number): Date {
  return addDays(startOfWeek(weekStart), amount * 7);
}

export function weekDates(weekStart: Date): string[] {
  const start = startOfWeek(weekStart);
  return Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(start, index)));
}

export function formatWeekRange(weekStart: Date, locale = 'zh-CN'): string {
  const start = startOfWeek(weekStart);
  const end = addDays(start, 6);
  const formatter = new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
  });
  return `${formatter.format(start)} – ${formatter.format(end)}`;
}

export function formatScheduleDate(value: string, locale = 'zh-CN'): string {
  const date = localDateFromIso(value);
  return new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}

export function isDateInRange(value: string, range: ScheduleRangeQuery): boolean {
  return value >= range.from && value <= range.to;
}
