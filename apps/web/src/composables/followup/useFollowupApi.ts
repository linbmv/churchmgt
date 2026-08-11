import {
  FOLLOWUP_STAGES,
  type FollowupStage,
  type ISODateTime,
  type UpdateFollowupStageDto,
  type UUID,
} from '@pacams/shared';

import { ApiError, apiClient } from '@/api/client';

export interface FollowupWorkerDto {
  userId: UUID | null;
  displayName: string;
}

export interface FollowupPersonDto {
  personId: UUID;
  displayName: string;
  stage: FollowupStage;
  dwellDays: number;
  stageChangedAt: ISODateTime | null;
  responsibleWorkers: FollowupWorkerDto[];
  groupNames: string[];
}

export interface FollowupStageColumnDto {
  stage: FollowupStage;
  count: number;
  people: FollowupPersonDto[];
}

export interface FollowupBoardDto {
  stages: FollowupStageColumnDto[];
  total: number;
}

export interface OverdueFollowupDto extends FollowupPersonDto {
  thresholdDays: number | null;
  overdueDays: number | null;
}

export interface FollowupBoardQuery {
  groupId?: UUID;
}

type UnknownRecord = Record<string, unknown>;

/** Keep the HTTP status and server message visible when M9 is not deployed. */
export function describeFollowupApiError(error: unknown, action: string): string {
  if (error instanceof ApiError) {
    const status = error.status > 0 ? `HTTP ${error.status}` : '网络错误';
    return `${action}失败（${status}）：${error.message}`;
  }
  if (error instanceof Error && error.message.trim()) {
    return `${action}失败：${error.message}`;
  }
  return `${action}失败：未知错误`;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStage(value: unknown): value is FollowupStage {
  return typeof value === 'string' && FOLLOWUP_STAGES.some((stage) => stage === value);
}

function firstString(record: UnknownRecord, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function firstNumber(record: UnknownRecord, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

function elapsedDays(value: string): number {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) throw new Error('跟进看板返回了无效的阶段变更时间');
  return Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000));
}

function normalizeWorkers(record: UnknownRecord): FollowupWorkerDto[] {
  const rawWorkers = record.responsibleWorkers ?? record.workers;
  if (Array.isArray(rawWorkers)) {
    return rawWorkers.flatMap((worker): FollowupWorkerDto[] => {
      if (typeof worker === 'string' && worker.trim()) {
        return [{ userId: null, displayName: worker }];
      }
      if (!isRecord(worker)) return [];
      const displayName = firstString(worker, ['displayName', 'name']);
      if (!displayName) return [];
      return [{ userId: firstString(worker, ['userId', 'id']), displayName }];
    });
  }

  const singleWorker = firstString(record, ['responsibleWorkerName', 'responsibleWorker']);
  return singleWorker ? [{ userId: null, displayName: singleWorker }] : [];
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
}

function normalizePerson(value: unknown, laneStage?: FollowupStage): FollowupPersonDto {
  if (!isRecord(value)) {
    throw new Error('跟进看板返回了无效的人员数据');
  }

  const personId = firstString(value, ['personId', 'id']);
  const displayName = firstString(value, ['displayName', 'name']);
  const rawStage = value.stage ?? value.followupStage;
  const stage = laneStage ?? (isStage(rawStage) ? rawStage : null);
  if (!personId || !displayName || !stage) {
    throw new Error('跟进看板人员数据缺少必要字段');
  }

  const stageChangedAt = firstString(value, ['stageChangedAt', 'enteredStageAt']);
  const reportedDwellDays = firstNumber(value, ['dwellDays', 'daysInStage', 'stageDays']);
  if (reportedDwellDays === null && stageChangedAt === null) {
    throw new Error('跟进看板人员数据缺少停留天数');
  }
  const dwellDays = Math.max(0, Math.floor(reportedDwellDays ?? elapsedDays(stageChangedAt!)));

  return {
    personId,
    displayName,
    stage,
    dwellDays,
    stageChangedAt,
    responsibleWorkers: normalizeWorkers(value),
    groupNames: normalizeStringArray(value.groupNames ?? value.groups),
  };
}

function lanePeople(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return null;
  const people = value.people ?? value.items ?? value.contacts;
  return Array.isArray(people) ? people : null;
}

function boardSource(response: unknown): unknown {
  if (!isRecord(response)) return response;
  return response.stages ?? response.columns ?? response;
}

export function normalizeFollowupBoard(response: unknown): FollowupBoardDto {
  const source = boardSource(response);
  if (!Array.isArray(source) && !isRecord(source)) {
    throw new Error('跟进看板返回格式不正确');
  }

  const byStage = new Map<FollowupStage, FollowupPersonDto[]>();
  if (Array.isArray(source)) {
    for (const lane of source) {
      if (!isRecord(lane) || !isStage(lane.stage)) {
        throw new Error('跟进看板阶段数据不完整');
      }
      const people = lanePeople(lane);
      if (!people) throw new Error('跟进看板阶段人员数据格式不正确');
      byStage.set(
        lane.stage,
        people.map((person) => normalizePerson(person, lane.stage as FollowupStage)),
      );
    }
  } else {
    const hasStage = FOLLOWUP_STAGES.some((stage) =>
      Object.prototype.hasOwnProperty.call(source, stage),
    );
    if (!hasStage) throw new Error('跟进看板缺少阶段数据');
    for (const stage of FOLLOWUP_STAGES) {
      const value = Object.prototype.hasOwnProperty.call(source, stage) ? source[stage] : [];
      const people = lanePeople(value);
      if (!people) throw new Error('跟进看板阶段人员数据格式不正确');
      byStage.set(
        stage,
        people.map((person) => normalizePerson(person, stage)),
      );
    }
  }

  const stages = FOLLOWUP_STAGES.map((stage): FollowupStageColumnDto => {
    const people = byStage.get(stage) ?? [];
    return { stage, count: people.length, people };
  });
  return {
    stages,
    total: stages.reduce((total, lane) => total + lane.people.length, 0),
  };
}

function unwrapOverdueItems(response: unknown): unknown[] {
  if (Array.isArray(response)) return response;
  if (isRecord(response) && Array.isArray(response.items)) return response.items;
  throw new Error('超期跟进返回格式不正确');
}

export function normalizeOverdueFollowups(response: unknown): OverdueFollowupDto[] {
  return unwrapOverdueItems(response).map((value) => {
    const person = normalizePerson(value);
    const record = value as UnknownRecord;
    const threshold = firstNumber(record, ['thresholdDays', 'stageDaysThreshold']);
    const overdue = firstNumber(record, ['overdueDays', 'daysOverdue']);
    return {
      ...person,
      thresholdDays: threshold === null ? null : Math.max(0, Math.floor(threshold)),
      overdueDays: overdue === null ? null : Math.max(0, Math.floor(overdue)),
    };
  });
}

function buildBoardPath(query: FollowupBoardQuery): string {
  if (!query.groupId) return '/followup/board';
  const params = new URLSearchParams({ groupId: query.groupId });
  return `/followup/board?${params.toString()}`;
}

export const followupApi = {
  async getBoard(query: FollowupBoardQuery = {}, showError = true): Promise<FollowupBoardDto> {
    const response = await apiClient.get<unknown>(buildBoardPath(query), { showError });
    return normalizeFollowupBoard(response);
  },

  async getOverdueContacts(showError = true): Promise<OverdueFollowupDto[]> {
    const response = await apiClient.get<unknown>('/followup/overdue', { showError });
    return normalizeOverdueFollowups(response);
  },

  async updateStage(personId: UUID, stage: FollowupStage): Promise<void> {
    const input: UpdateFollowupStageDto = { stage };
    await apiClient.patch<unknown>(`/followup/${encodeURIComponent(personId)}/stage`, input);
  },
};

export function useFollowupApi() {
  return followupApi;
}
