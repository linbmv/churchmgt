export function formatVisitDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return `${match[1]}年${Number(match[2])}月${Number(match[3])}日`;
}

export function joinVisitNames(items: readonly { displayName: string }[]): string {
  return items.map(({ displayName }) => displayName).join('、');
}
