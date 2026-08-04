import type { UUID } from './common';

export type HouseholdMemberRole = 'head' | 'spouse' | 'child' | 'elder';
export type PersonRelationshipType = 'spouse' | 'parent' | 'child' | 'sibling';

export interface Household {
  id: UUID;
  name: string;
  address: string | null;
}

export interface HouseholdMember {
  householdId: UUID;
  personId: UUID;
  role: HouseholdMemberRole;
}

export interface PersonRelationship {
  id: UUID;
  subjectId: UUID;
  relatedId: UUID;
  type: PersonRelationshipType;
}
