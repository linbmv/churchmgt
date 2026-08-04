export const ResourceType = {
  Sermon: 'sermon',
  Book: 'book',
  Training: 'training',
  Hymn: 'hymn',
} as const;

export type ResourceType = (typeof ResourceType)[keyof typeof ResourceType];

export const ResourceLinkKind = {
  Transcript: 'transcript',
  Audio: 'audio',
  Video: 'video',
  Ebook: 'ebook',
} as const;

export type ResourceLinkKind = (typeof ResourceLinkKind)[keyof typeof ResourceLinkKind];
