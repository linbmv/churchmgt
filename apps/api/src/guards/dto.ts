export function maskPhone(phone: string): string {
  const value = phone.trim();

  if (value.length < 7) {
    return '*'.repeat(Math.max(value.length, 4));
  }

  return `${value.slice(0, 3)}****${value.slice(-4)}`;
}

export function pickDtoFields<T extends object, K extends keyof T>(
  source: T,
  allowedFields: readonly K[],
): Pick<T, K> {
  return Object.fromEntries(allowedFields.map((field) => [field, source[field]])) as Pick<T, K>;
}
