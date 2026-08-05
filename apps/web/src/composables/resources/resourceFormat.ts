import { ResourceLinkKind, ResourceType } from '@pacams/shared';

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  [ResourceType.Sermon]: '讲道信息',
  [ResourceType.Book]: '属灵书籍',
  [ResourceType.Training]: '培训资料',
  [ResourceType.Hymn]: '诗歌',
};

export const RESOURCE_LINK_KIND_LABELS: Record<ResourceLinkKind, string> = {
  [ResourceLinkKind.Transcript]: '文字稿',
  [ResourceLinkKind.Audio]: '音频',
  [ResourceLinkKind.Video]: '视频',
  [ResourceLinkKind.Ebook]: '电子书',
};

export const RESOURCE_TYPE_OPTIONS = Object.values(ResourceType).map((value) => ({
  value,
  label: RESOURCE_TYPE_LABELS[value],
}));

export const RESOURCE_LINK_KIND_OPTIONS = Object.values(ResourceLinkKind).map((value) => ({
  value,
  label: RESOURCE_LINK_KIND_LABELS[value],
}));

export function formatResourceDate(value: string | null): string {
  return value ? value.replaceAll('-', '.') : '日期未注明';
}

export function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
