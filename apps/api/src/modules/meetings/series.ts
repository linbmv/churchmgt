import {
  MEETING_SERIES_GENERATION_WEEKS,
  RosterMode,
  type MeetingStatus,
  type MeetingType,
  type UUID,
} from '@pacams/shared';

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export type MeetingRecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly';

export interface MeetingRecurrenceInput {
  freq: MeetingRecurrenceFrequency;
  day: number;
  time: string;
}

export interface StoredMeetingRecurrence {
  freq: 'weekly' | 'monthly';
  interval?: number;
  day: number;
  time: string;
}

export interface CreateMeetingSeriesInput {
  name: string;
  meetingType: MeetingType;
  recurrence: MeetingRecurrenceInput;
  location?: string | null;
  targetGroupIds?: UUID[];
  active?: boolean;
}

export interface UpdateMeetingSeriesInput {
  name?: string;
  meetingType?: MeetingType;
  recurrence?: MeetingRecurrenceInput;
  location?: string | null;
  targetGroupIds?: UUID[];
  active?: boolean;
  syncFutureMeetings?: boolean;
}

export interface MeetingSeriesRecord {
  id: UUID;
  name: string;
  meetingType: MeetingType;
  recurrence: MeetingRecurrenceInput;
  location: string | null;
  targetGroupIds: UUID[];
  active: boolean;
}

export interface GeneratedMeetingDraft {
  seriesId: UUID;
  meetingType: MeetingType;
  title: string;
  scheduledAt: Date;
  location: string | null;
  speaker: null;
  scripture: null;
  theme: null;
  rosterMode: (typeof RosterMode)[keyof typeof RosterMode];
  status: MeetingStatus;
}

export function seriesHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

export function normalizeSeriesName(name: string): string {
  const normalized = name.trim();

  if (!normalized) {
    throw seriesHttpError(400, 'INVALID_SERIES_NAME', 'Meeting series name is required');
  }

  return normalized;
}

export function normalizeRecurrence(input: MeetingRecurrenceInput): StoredMeetingRecurrence {
  const frequency = String(input.freq);

  if (!TIME_PATTERN.test(input.time)) {
    throw seriesHttpError(400, 'INVALID_RECURRENCE_TIME', 'Recurrence time must be HH:mm');
  }

  if (!Number.isInteger(input.day)) {
    throw seriesHttpError(400, 'INVALID_RECURRENCE_DAY', 'Recurrence day must be an integer');
  }

  if (frequency === 'monthly') {
    if (input.day < 1 || input.day > 31) {
      throw seriesHttpError(
        400,
        'INVALID_RECURRENCE_DAY',
        'Monthly recurrence day must be between 1 and 31',
      );
    }

    return { freq: 'monthly', day: input.day, time: input.time };
  }

  if (frequency !== 'weekly' && frequency !== 'biweekly') {
    throw seriesHttpError(400, 'INVALID_RECURRENCE_FREQUENCY', 'Recurrence frequency is invalid');
  }

  if (input.day < 0 || input.day > 6) {
    throw seriesHttpError(
      400,
      'INVALID_RECURRENCE_DAY',
      'Weekly recurrence day must be between 0 and 6',
    );
  }

  return {
    freq: 'weekly',
    ...(frequency === 'biweekly' ? { interval: 2 } : {}),
    day: input.day,
    time: input.time,
  };
}

export function toMeetingRecurrence(recurrence: StoredMeetingRecurrence): MeetingRecurrenceInput {
  return {
    freq: recurrence.freq === 'weekly' && recurrence.interval === 2 ? 'biweekly' : recurrence.freq,
    day: recurrence.day,
    time: recurrence.time,
  };
}

export function generateMeetingDates(
  recurrence: MeetingRecurrenceInput,
  from: Date,
  weeks = MEETING_SERIES_GENERATION_WEEKS,
): Date[] {
  const stored = normalizeRecurrence(recurrence);

  if (!Number.isInteger(weeks) || weeks < 1) {
    throw seriesHttpError(400, 'INVALID_GENERATION_WINDOW', 'Generation weeks must be positive');
  }

  if (Number.isNaN(from.getTime())) {
    throw seriesHttpError(400, 'INVALID_GENERATION_START', 'Generation start is invalid');
  }

  const [hourText, minuteText] = recurrence.time.split(':');
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const end = new Date(from.getTime() + weeks * 7 * DAY_IN_MILLISECONDS);
  const dates: Date[] = [];

  if (stored.freq === 'monthly') {
    let year = from.getUTCFullYear();
    let month = from.getUTCMonth();

    while (Date.UTC(year, month, 1) < end.getTime()) {
      const candidate = new Date(Date.UTC(year, month, stored.day, hour, minute));

      if (
        candidate.getUTCFullYear() === year &&
        candidate.getUTCMonth() === month &&
        candidate.getUTCDate() === stored.day &&
        candidate >= from &&
        candidate < end
      ) {
        dates.push(candidate);
      }

      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }

    return dates;
  }

  const startOfDay = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  let matchingDayIndex = 0;

  for (let offset = 0; offset < weeks * 7; offset += 1) {
    const day = new Date(startOfDay + offset * DAY_IN_MILLISECONDS);

    if (day.getUTCDay() !== stored.day) {
      continue;
    }

    const candidate = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute),
    );

    if (candidate < from || candidate >= end) {
      continue;
    }

    if ((stored.interval ?? 1) === 1 || matchingDayIndex % 2 === 0) {
      dates.push(candidate);
    }

    matchingDayIndex += 1;
  }

  return dates;
}

export function generateSeriesMeetingDrafts(
  series: Pick<
    MeetingSeriesRecord,
    'id' | 'name' | 'meetingType' | 'recurrence' | 'location' | 'targetGroupIds'
  >,
  from: Date,
): GeneratedMeetingDraft[] {
  const rosterMode = series.targetGroupIds.length > 0 ? RosterMode.Groups : RosterMode.All;

  return generateMeetingDates(series.recurrence, from).map((scheduledAt) => ({
    seriesId: series.id,
    meetingType: series.meetingType,
    title: series.name,
    scheduledAt,
    location: series.location,
    speaker: null,
    scripture: null,
    theme: null,
    rosterMode,
    status: 'planned',
  }));
}
