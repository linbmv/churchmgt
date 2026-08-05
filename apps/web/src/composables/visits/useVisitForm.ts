import type { CreateVisitRequestDto, UUID } from '@pacams/shared';
import { reactive } from 'vue';

export const VISIT_TAG_OPTIONS = [
  '身体健康',
  '信仰坚固',
  '需代祷',
  '缺席关怀',
  '家庭关怀',
  '福音跟进',
] as const;

export interface VisitFormDefaults {
  subjectIds?: UUID[];
  workerIds?: UUID[];
}

export interface VisitFormModel {
  occurredAt: string;
  subjectIds: UUID[];
  workerIds: UUID[];
  tags: string[];
  summary: string;
  followUpAt: string;
}

export function toLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function useVisitForm(defaults: VisitFormDefaults = {}) {
  const form = reactive<VisitFormModel>({
    occurredAt: toLocalIsoDate(),
    subjectIds: [...(defaults.subjectIds ?? [])],
    workerIds: [...(defaults.workerIds ?? [])],
    tags: [],
    summary: '',
    followUpAt: '',
  });

  function reset(nextDefaults: VisitFormDefaults = defaults): void {
    form.occurredAt = toLocalIsoDate();
    form.subjectIds = [...(nextDefaults.subjectIds ?? [])];
    form.workerIds = [...(nextDefaults.workerIds ?? [])];
    form.tags = [];
    form.summary = '';
    form.followUpAt = '';
  }

  function toggleTag(tag: string): void {
    form.tags = form.tags.includes(tag)
      ? form.tags.filter((current) => current !== tag)
      : [...form.tags, tag];
  }

  function validate(): string | null {
    if (form.subjectIds.length === 0) return '请至少选择一位被探访人';
    if (form.workerIds.length === 0) return '请至少选择一位探访人';
    if (!form.occurredAt) return '请选择探访日期';
    if (!form.summary.trim()) return '请填写探访内容';
    return null;
  }

  function toRequest(): CreateVisitRequestDto {
    const summary = form.summary.trim();
    return {
      occurredAt: form.occurredAt,
      subjectIds: [...form.subjectIds],
      workerIds: [...form.workerIds],
      tags: [...form.tags],
      summary,
      ...(form.followUpAt
        ? {
            followUp: {
              note: summary,
              at: form.followUpAt,
            },
          }
        : {}),
    };
  }

  return {
    form,
    reset,
    toggleTag,
    toRequest,
    validate,
  };
}
