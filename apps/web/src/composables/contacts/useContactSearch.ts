import type { ContactListItemDto, MaskedContactListItemDto } from '@pacams/shared';
import { onScopeDispose, ref, watch } from 'vue';

export type ContactListRecord = ContactListItemDto | MaskedContactListItemDto;

export type SearchableContact = ContactListRecord & {
  pinyinFull?: string | null;
  pinyinInitials?: string | null;
};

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

export function normalizeContactSearch(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('zh-CN')
    .replace(/[\s'-]+/g, '');
}

export function contactMatchesQuery(contact: SearchableContact, query: string): boolean {
  const normalizedQuery = normalizeContactSearch(query);
  if (!normalizedQuery) return true;

  return [contact.displayName, contact.pinyinFull, contact.pinyinInitials]
    .filter((value): value is string => Boolean(value))
    .some((value) => normalizeContactSearch(value).includes(normalizedQuery));
}

export function getContactInitial(contact: SearchableContact): string {
  const pinyinInitial = contact.pinyinInitials?.trim().charAt(0).toUpperCase();
  if (pinyinInitial && /^[A-Z]$/.test(pinyinInitial)) return pinyinInitial;

  const firstCharacter = contact.displayName.trim().charAt(0);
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

export function sortContactsByPinyin<T extends SearchableContact>(contacts: readonly T[]): T[] {
  return contacts
    .map((contact, index) => ({ contact, index }))
    .sort((left, right) => {
      const leftKey = left.contact.pinyinFull?.trim() || left.contact.displayName;
      const rightKey = right.contact.pinyinFull?.trim() || right.contact.displayName;
      return pinyinCollator.compare(leftKey, rightKey) || left.index - right.index;
    })
    .map(({ contact }) => contact);
}

export function useContactSearch(initialQuery = '', delay = 300) {
  const query = ref(initialQuery);
  const debouncedQuery = ref(initialQuery.trim());
  let timer: ReturnType<typeof setTimeout> | undefined;

  watch(query, (value) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      debouncedQuery.value = value.trim();
    }, delay);
  });

  onScopeDispose(() => {
    if (timer !== undefined) clearTimeout(timer);
  });

  return {
    query,
    debouncedQuery,
    matches: contactMatchesQuery,
  };
}
