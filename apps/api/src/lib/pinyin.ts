import { pinyin } from 'pinyin-pro';

export interface PinyinFields {
  pinyinFull: string;
  pinyinInitials: string;
}

function normalize(value: string): string {
  return value.replaceAll(/\s+/g, '').toLowerCase();
}

export function getPinyinFields(displayName: string): PinyinFields {
  const options = {
    mode: 'surname',
    surname: 'head',
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
  } as const;
  const full = pinyin(displayName.trim(), options);
  const initials = pinyin(displayName.trim(), { ...options, pattern: 'first' });

  return {
    pinyinFull: normalize(full.join('')),
    pinyinInitials: normalize(initials.join('')),
  };
}
