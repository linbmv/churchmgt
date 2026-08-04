export interface MeetingNameRecord {
  displayName: string;
  pinyinFull?: string | null;
  pinyinInitials?: string | null;
}

const pinyinCollator = new Intl.Collator('zh-CN-u-co-pinyin', {
  sensitivity: 'base',
});

const pinyinBoundaries = [
  ['A', '阿'],
  ['B', '八'],
  ['C', '嚓'],
  ['D', '搭'],
  ['E', '蛾'],
  ['F', '发'],
  ['G', '噶'],
  ['H', '哈'],
  ['J', '击'],
  ['K', '喀'],
  ['L', '垃'],
  ['M', '妈'],
  ['N', '拿'],
  ['O', '哦'],
  ['P', '啪'],
  ['Q', '期'],
  ['R', '然'],
  ['S', '撒'],
  ['T', '塌'],
  ['W', '挖'],
  ['X', '昔'],
  ['Y', '压'],
  ['Z', '匝'],
] as const;

export function getMeetingInitial(record: MeetingNameRecord): string {
  const pinyinInitial = record.pinyinInitials?.trim().charAt(0).toUpperCase();
  if (pinyinInitial && /^[A-Z]$/.test(pinyinInitial)) return pinyinInitial;

  const firstCharacter = record.displayName.trim().charAt(0);
  if (!firstCharacter) return '#';
  const latinInitial = firstCharacter.toUpperCase();
  if (/^[A-Z]$/.test(latinInitial)) return latinInitial;

  let initial = '#';
  for (const [letter, boundary] of pinyinBoundaries) {
    if (pinyinCollator.compare(firstCharacter, boundary) < 0) break;
    initial = letter;
  }
  return initial;
}

export function sortMeetingRows<T extends MeetingNameRecord>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftKey = left.row.pinyinFull?.trim() || left.row.displayName;
      const rightKey = right.row.pinyinFull?.trim() || right.row.displayName;
      return pinyinCollator.compare(leftKey, rightKey) || left.index - right.index;
    })
    .map(({ row }) => row);
}
