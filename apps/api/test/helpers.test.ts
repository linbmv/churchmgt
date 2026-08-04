import { describe, expect, it } from 'vitest';

import { maskPhone, pickDtoFields } from '../src/guards';
import { getPinyinFields } from '../src/lib/pinyin';

describe('DTO helpers', () => {
  it('masks a phone number', () => {
    expect(maskPhone('13812345678')).toBe('138****5678');
  });

  it('returns only explicitly allowed fields', () => {
    const source = { id: 'person-1', displayName: 'Example', phone: '13812345678' };

    expect(pickDtoFields(source, ['id', 'displayName'])).toEqual({
      id: 'person-1',
      displayName: 'Example',
    });
  });
});

describe('pinyin fields', () => {
  it('generates full pinyin and initials', () => {
    expect(getPinyinFields('张三')).toEqual({
      pinyinFull: 'zhangsan',
      pinyinInitials: 'zs',
    });
  });
});
