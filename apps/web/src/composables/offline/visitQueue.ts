import type { CreateVisitRequestDto, VisitDto } from '@pacams/shared';
import { showSuccessToast } from 'vant';

import { apiClient, ApiError } from '@/api/client';
import { pinia } from '@/stores';
import { useAuthStore } from '@/stores/auth';

const DATABASE_NAME = 'pacams-offline';
const DATABASE_VERSION = 1;
const STORE_NAME = 'keyval';
const QUEUE_KEY = 'visit-queue';

export interface QueuedVisit {
  id: string;
  idempotency_key: string;
  payload: CreateVisitRequestDto;
  queuedAt: string;
  userId: string;
}

export type VisitSubmitResult = 'saved' | 'queued';

let databasePromise: Promise<IDBDatabase> | null = null;
let queueMutation = Promise.resolve();
let replayPromise: Promise<number> | null = null;
let replayListenerUsers = 0;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('无法打开离线存储'));
    request.onblocked = () => reject(new Error('离线存储正在被其他页面占用'));
  });

  return databasePromise;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('离线存储操作失败'));
    transaction.onabort = () => reject(transaction.error ?? new Error('离线存储操作已取消'));
  });
}

async function getValue<T>(key: IDBValidKey): Promise<T | undefined> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).get(key);
  const value = await new Promise<T | undefined>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error('读取离线记录失败'));
  });
  await transactionDone(transaction);
  return value;
}

async function setValue<T>(key: IDBValidKey, value: T): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  transaction.objectStore(STORE_NAME).put(value, key);
  await transactionDone(transaction);
}

function mutateQueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queueMutation.then(operation, operation);
  queueMutation = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function readQueue(): Promise<QueuedVisit[]> {
  return (await getValue<QueuedVisit[]>(QUEUE_KEY)) ?? [];
}

function createIdempotencyKey(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const versionByte = bytes[6];
  const variantByte = bytes[8];
  if (versionByte !== undefined) bytes[6] = (versionByte & 0x0f) | 0x40;
  if (variantByte !== undefined) bytes[8] = (variantByte & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

async function enqueueVisit(
  payload: CreateVisitRequestDto,
  idempotencyKey: string,
): Promise<QueuedVisit> {
  const authStore = useAuthStore(pinia);
  if (!authStore.user) throw new Error('登录状态已失效，无法离线暂存');

  const item: QueuedVisit = {
    id: idempotencyKey,
    idempotency_key: idempotencyKey,
    payload,
    queuedAt: new Date().toISOString(),
    userId: authStore.user.id,
  };

  await mutateQueue(async () => {
    const queue = await readQueue();
    await setValue(QUEUE_KEY, [...queue.filter((queued) => queued.id !== item.id), item]);
  });
  return item;
}

async function removeQueuedVisit(id: string): Promise<void> {
  await mutateQueue(async () => {
    const queue = await readQueue();
    await setValue(
      QUEUE_KEY,
      queue.filter((item) => item.id !== id),
    );
  });
}

async function sendVisit(payload: CreateVisitRequestDto, idempotencyKey: string): Promise<void> {
  await apiClient.post<VisitDto>('/visits', payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
    showError: false,
  });
}

export async function submitVisitWithOfflineFallback(
  payload: CreateVisitRequestDto,
): Promise<VisitSubmitResult> {
  const idempotencyKey = createIdempotencyKey();
  try {
    await sendVisit(payload, idempotencyKey);
    return 'saved';
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    try {
      await enqueueVisit(payload, idempotencyKey);
      return 'queued';
    } catch {
      throw new Error('离线暂存失败，请保留本页并稍后重试');
    }
  }
}

async function replayQueuedVisits(): Promise<number> {
  if (!navigator.onLine) return 0;

  const authStore = useAuthStore(pinia);
  const userId = authStore.user?.id;
  if (!userId) return 0;

  const queue = await readQueue();
  let synced = 0;

  for (const item of queue) {
    if (item.userId !== userId) continue;
    try {
      await sendVisit(item.payload, item.idempotency_key);
      await removeQueuedVisit(item.id);
      synced += 1;
    } catch (error) {
      if (isNetworkError(error)) break;
    }
  }

  if (synced > 0) {
    showSuccessToast({
      message: `已自动同步 ${synced} 条离线探访记录`,
      duration: 3600,
      className: 'offline-sync-toast',
      wordBreak: 'break-word',
    });
  }
  return synced;
}

export function replayVisitQueue(): Promise<number> {
  replayPromise ??= replayQueuedVisits().finally(() => {
    replayPromise = null;
  });
  return replayPromise;
}

function handleOnline(): void {
  void replayVisitQueue();
}

export function startVisitQueueReplay(): () => void {
  replayListenerUsers += 1;
  if (replayListenerUsers === 1) {
    window.addEventListener('online', handleOnline);
    if (navigator.onLine) void replayVisitQueue();
  }

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    replayListenerUsers = Math.max(0, replayListenerUsers - 1);
    if (replayListenerUsers === 0) {
      window.removeEventListener('online', handleOnline);
    }
  };
}
