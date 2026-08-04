import type { AttendanceMethod, MeetingRosterRowDto, UUID } from '@pacams/shared';
import { computed, onBeforeUnmount, ref, type Ref } from 'vue';

import { useMeetingsStore } from '@/stores/meetings';
import { notifySuccess } from '@/utils/feedback';

import { createIdempotencyKey } from './useMeetingsApi';

const UNDO_WINDOW_MS = 8_000;

interface PendingCheckIn {
  personId: UUID;
  displayName: string;
  method: AttendanceMethod;
  idempotencyKey: string;
  expiresAt: number;
  timer: number;
}

export interface DeferredCheckInOptions {
  onCommitted?: (personId: UUID) => void | Promise<void>;
  onFailed?: (personId: UUID) => void | Promise<void>;
}

export function useDeferredCheckIn(meetingId: Ref<UUID>, options: DeferredCheckInOptions = {}) {
  const meetingsStore = useMeetingsStore();
  const pending = ref<PendingCheckIn[]>([]);
  const clock = ref(Date.now());
  const clockTimer = window.setInterval(() => {
    clock.value = Date.now();
  }, 250);
  const pendingIds = computed(
    () => new Set<UUID>(pending.value.map((operation) => operation.personId)),
  );
  const latestPending = computed(() => pending.value.at(-1) ?? null);
  const undoSeconds = computed(() => {
    const operation = latestPending.value;
    return operation ? Math.max(0, Math.ceil((operation.expiresAt - clock.value) / 1000)) : 0;
  });

  function removePending(personId: UUID): PendingCheckIn | null {
    const index = pending.value.findIndex((operation) => operation.personId === personId);
    if (index < 0) return null;
    const [operation] = pending.value.splice(index, 1);
    return operation ?? null;
  }

  async function commit(personId: UUID): Promise<void> {
    const operation = removePending(personId);
    if (!operation) return;
    window.clearTimeout(operation.timer);

    try {
      await meetingsStore.checkIn(
        meetingId.value,
        operation.personId,
        operation.method,
        operation.idempotencyKey,
      );
      await options.onCommitted?.(operation.personId);
    } catch {
      await options.onFailed?.(operation.personId);
    }
  }

  function schedule(row: MeetingRosterRowDto, method: AttendanceMethod): void {
    if (pendingIds.value.has(row.personId)) return;

    const operation: PendingCheckIn = {
      personId: row.personId,
      displayName: row.displayName,
      method,
      idempotencyKey: createIdempotencyKey(),
      expiresAt: Date.now() + UNDO_WINDOW_MS,
      timer: 0,
    };
    operation.timer = window.setTimeout(() => {
      void commit(operation.personId);
    }, UNDO_WINDOW_MS);
    pending.value.push(operation);
  }

  function undo(personId = latestPending.value?.personId): void {
    if (!personId) return;
    const operation = removePending(personId);
    if (!operation) return;
    window.clearTimeout(operation.timer);
    notifySuccess(`已撤销“${operation.displayName}”的签到`);
  }

  function flush(): void {
    for (const operation of [...pending.value]) {
      void commit(operation.personId);
    }
  }

  onBeforeUnmount(() => {
    window.clearInterval(clockTimer);
    flush();
  });

  return {
    latestPending,
    pendingIds,
    schedule,
    undo,
    undoSeconds,
  };
}
