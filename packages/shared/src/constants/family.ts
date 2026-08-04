export const RelationshipType = {
  Spouse: 'spouse',
  Parent: 'parent',
  Child: 'child',
  Sibling: 'sibling',
} as const;

export type RelationshipType = (typeof RelationshipType)[keyof typeof RelationshipType];

export const RelationshipSuggestionKind = {
  CommonChild: 'common_child',
} as const;

export type RelationshipSuggestionKind =
  (typeof RelationshipSuggestionKind)[keyof typeof RelationshipSuggestionKind];

export const RelationshipConflictCode = {
  SpouseExists: 'spouse_exists',
} as const;

export type RelationshipConflictCode =
  (typeof RelationshipConflictCode)[keyof typeof RelationshipConflictCode];
