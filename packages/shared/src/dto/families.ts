import type {
  PersonType,
  RelationshipConflictCode,
  RelationshipSuggestionKind,
  RelationshipType,
} from '../constants';
import type { HouseholdMemberRole, PersonRelationship, UUID } from '../types';

export interface FamilyPersonDto {
  id: UUID;
  displayName: string;
}

export interface FamilyHouseholdMemberDto extends FamilyPersonDto {
  role: HouseholdMemberRole;
}

export interface FamilyHouseholdDto {
  id: UUID;
  name: string;
  address: string | null;
  members: FamilyHouseholdMemberDto[];
}

export interface FamilyRelationshipDto {
  id: UUID;
  subjectId: UUID;
  relatedId: UUID;
  type: RelationshipType;
  relatedPerson: FamilyPersonDto;
}

export interface FamilyViewDto {
  personId: UUID;
  household: FamilyHouseholdDto | null;
  relationships: FamilyRelationshipDto[];
}

export interface CreateRelationshipRequestDto {
  subjectId: UUID;
  relatedId: UUID;
  type: RelationshipType;
}

export interface CommonChildRelationshipSuggestionDto {
  kind: typeof RelationshipSuggestionKind.CommonChild;
  child: FamilyPersonDto;
  parentIds: [UUID, UUID];
}

export interface CreateRelationshipResponseDto {
  relationship: PersonRelationship;
  reverseRelationship: PersonRelationship;
  suggestions: CommonChildRelationshipSuggestionDto[];
}

export interface SpouseConflictWarningResponseDto {
  code: typeof RelationshipConflictCode.SpouseExists;
  message: string;
  personId: UUID;
  existingSpouse: FamilyPersonDto;
  canOverride: boolean;
}

export interface DeleteRelationshipRequestDto {
  confirm: boolean;
}

export interface FamilyGraphNodeDto extends FamilyPersonDto {
  personType: PersonType;
  status: string;
  householdId: UUID | null;
  householdRole: HouseholdMemberRole | null;
}

export interface FamilyGraphEdgeDto {
  id: UUID;
  source: UUID;
  target: UUID;
  type: RelationshipType;
}

export interface FamilyGraphDto {
  nodes: FamilyGraphNodeDto[];
  edges: FamilyGraphEdgeDto[];
}
