import type { UUID } from '@pacams/shared';

const PERSONAL_QR_PREFIX = 'pacams-checkin:';

export interface PersonalQrPayload {
  version: 1;
  meetingId: UUID;
  personId: UUID;
}

export function createPersonalQrValue(meetingId: UUID, personId: UUID): string {
  const payload: PersonalQrPayload = { version: 1, meetingId, personId };
  const encoded = btoa(JSON.stringify(payload))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '');
  return `${PERSONAL_QR_PREFIX}${encoded}`;
}

export function parsePersonalQrValue(value: string): PersonalQrPayload | null {
  if (!value.startsWith(PERSONAL_QR_PREFIX)) return null;

  try {
    const encoded = value
      .slice(PERSONAL_QR_PREFIX.length)
      .replaceAll('-', '+')
      .replaceAll('_', '/');
    const padded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as Partial<PersonalQrPayload>;
    if (
      payload.version !== 1 ||
      typeof payload.meetingId !== 'string' ||
      typeof payload.personId !== 'string'
    ) {
      return null;
    }
    return {
      version: 1,
      meetingId: payload.meetingId,
      personId: payload.personId,
    };
  } catch {
    return null;
  }
}

function hashValue(value: string): number {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function finderCell(x: number, y: number, offsetX: number, offsetY: number): boolean | null {
  const localX = x - offsetX;
  const localY = y - offsetY;
  if (localX < 0 || localX > 6 || localY < 0 || localY > 6) return null;
  return (
    localX === 0 ||
    localX === 6 ||
    localY === 0 ||
    localY === 6 ||
    (localX >= 2 && localX <= 4 && localY >= 2 && localY <= 4)
  );
}

export function buildQrPreviewCells(value: string): boolean[] {
  const size = 29;
  const seed = hashValue(value);
  const cells: boolean[] = [];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const finder =
        finderCell(x, y, 0, 0) ?? finderCell(x, y, size - 7, 0) ?? finderCell(x, y, 0, size - 7);
      if (finder !== null) {
        cells.push(finder);
        continue;
      }
      const mixed = Math.imul(x + 1, 2654435761) ^ Math.imul(y + 1, 2246822519) ^ seed;
      cells.push((mixed >>> 0) % 7 < 3);
    }
  }

  return cells;
}

export const qrPreviewSize = 29;
