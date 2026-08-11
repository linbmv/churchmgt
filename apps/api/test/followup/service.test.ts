import { describe, expect, it } from 'vitest';

import {
  computeDwellDays,
  FOLLOWUP_STAGE_THRESHOLD_DAYS,
  followupThresholdDays,
  isFollowupStage,
  toOverdueFollowup,
} from '../../src/modules/followup/service';
import type { FollowupPersonDto } from '../../src/modules/followup/types';

const NOW = new Date('2026-08-11T12:00:00.000Z');

function person(overrides: Partial<FollowupPersonDto> = {}): FollowupPersonDto {
  return {
    personId: '22222222-2222-4222-8222-222222222222',
    displayName: '新朋友',
    stage: 'new_contact',
    dwellDays: 0,
    stageChangedAt: null,
    responsibleWorkers: [],
    groupNames: [],
    ...overrides,
  };
}

describe('computeDwellDays', () => {
  it('floors elapsed whole days since the stage change', () => {
    expect(computeDwellDays('2026-08-08T00:00:00.000Z', NOW)).toBe(3);
  });

  it('returns zero for missing, future, or invalid timestamps', () => {
    expect(computeDwellDays(null, NOW)).toBe(0);
    expect(computeDwellDays('2026-08-12T00:00:00.000Z', NOW)).toBe(0);
    expect(computeDwellDays('not-a-date', NOW)).toBe(0);
  });
});

describe('followupThresholdDays', () => {
  it('defines thresholds only for active pipeline stages', () => {
    expect(followupThresholdDays('new_contact')).toBe(7);
    expect(followupThresholdDays('contacted')).toBe(14);
    expect(followupThresholdDays('attending')).toBe(30);
    expect(followupThresholdDays('baptized')).toBeNull();
    expect(followupThresholdDays('member')).toBeNull();
    expect(followupThresholdDays('inactive')).toBeNull();
  });

  it('covers every stage exactly once', () => {
    expect(Object.keys(FOLLOWUP_STAGE_THRESHOLD_DAYS).sort()).toEqual(
      ['attending', 'baptized', 'contacted', 'inactive', 'member', 'new_contact'].sort(),
    );
  });
});

describe('toOverdueFollowup', () => {
  it('marks a person overdue once dwell time exceeds the stage threshold', () => {
    const overdue = toOverdueFollowup(person({ stage: 'new_contact', dwellDays: 12 }));

    expect(overdue).toMatchObject({ thresholdDays: 7, overdueDays: 5 });
  });

  it('is not overdue at exactly the threshold', () => {
    expect(toOverdueFollowup(person({ stage: 'contacted', dwellDays: 14 }))).toBeNull();
  });

  it('never flags stages without a threshold', () => {
    expect(toOverdueFollowup(person({ stage: 'member', dwellDays: 400 }))).toBeNull();
  });
});

describe('isFollowupStage', () => {
  it('accepts only known stages', () => {
    expect(isFollowupStage('attending')).toBe(true);
    expect(isFollowupStage('graduated')).toBe(false);
    expect(isFollowupStage(null)).toBe(false);
  });
});
