import { Role } from '@pacams/shared';
import { describe, expect, it } from 'vitest';

import {
  canManagePrayerItem,
  isPrayerAdministrator,
  isPrayerWorker,
} from '../../src/modules/prayer/access';
import type { PrayerActor } from '../../src/modules/prayer/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '33333333-3333-4333-8333-333333333333';

function actor(roles: Role[]): PrayerActor {
  return { userId: USER_ID, personId: PERSON_ID, roles };
}

describe('isPrayerAdministrator', () => {
  it('accepts super admins and admins only', () => {
    expect(isPrayerAdministrator(actor([Role.SuperAdmin]))).toBe(true);
    expect(isPrayerAdministrator(actor([Role.Admin]))).toBe(true);
    expect(isPrayerAdministrator(actor([Role.GroupLeader]))).toBe(false);
    expect(isPrayerAdministrator(actor([Role.Member]))).toBe(false);
  });
});

describe('isPrayerWorker', () => {
  it('accepts administrators and group leaders, not plain members', () => {
    expect(isPrayerWorker(actor([Role.SuperAdmin]))).toBe(true);
    expect(isPrayerWorker(actor([Role.Admin]))).toBe(true);
    expect(isPrayerWorker(actor([Role.GroupLeader]))).toBe(true);
    expect(isPrayerWorker(actor([Role.Member]))).toBe(false);
  });
});

describe('canManagePrayerItem', () => {
  it('allows the author', () => {
    expect(canManagePrayerItem(actor([Role.Member]), USER_ID)).toBe(true);
  });

  it('allows administrators for items of other authors', () => {
    expect(canManagePrayerItem(actor([Role.Admin]), OTHER_ID)).toBe(true);
  });

  it('rejects non-author members and group leaders', () => {
    expect(canManagePrayerItem(actor([Role.Member]), OTHER_ID)).toBe(false);
    expect(canManagePrayerItem(actor([Role.GroupLeader]), OTHER_ID)).toBe(false);
  });

  it('rejects non-administrators when the author account was removed', () => {
    expect(canManagePrayerItem(actor([Role.Member]), null)).toBe(false);
    expect(canManagePrayerItem(actor([Role.SuperAdmin]), null)).toBe(true);
  });
});
