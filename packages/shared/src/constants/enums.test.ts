// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import assert from 'node:assert/strict';
// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import test from 'node:test';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as family from './family.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { GroupKind } from './group.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { PersonType } from './person.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as resource from './resource.ts';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import { Role } from './role.ts';

function assertEnumContract(
  actual: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): void {
  assert.deepEqual(actual, expected);
  const values = Object.values(actual);
  assert.equal(new Set(values).size, values.length, 'enum values must be unique');
  for (const [key, value] of Object.entries(actual)) {
    assert.equal(value, key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase());
  }
}

test('family relationships preserve all supported directions and unique values', () => {
  assertEnumContract(family.RelationshipType, {
    Spouse: 'spouse',
    Parent: 'parent',
    Child: 'child',
    Sibling: 'sibling',
  });
});

test('family suggestion kinds preserve the common-child wire value', () => {
  assertEnumContract(family.RelationshipSuggestionKind, { CommonChild: 'common_child' });
});

test('family conflict codes preserve the existing-spouse wire value', () => {
  assertEnumContract(family.RelationshipConflictCode, { SpouseExists: 'spouse_exists' });
});

test('group kinds retain the complete organizational and ministry categories', () => {
  assertEnumContract(GroupKind, {
    District: 'district',
    Serving: 'serving',
    Gospel: 'gospel',
    Other: 'other',
  });
});

test('person types distinguish members from gospel friends', () => {
  assertEnumContract(PersonType, { Member: 'member', GospelFriend: 'gospel_friend' });
});

test('resource types preserve all four content categories', () => {
  assertEnumContract(resource.ResourceType, {
    Sermon: 'sermon',
    Book: 'book',
    Training: 'training',
    Hymn: 'hymn',
  });
});

test('resource link kinds preserve text, audio, video and ebook formats', () => {
  assertEnumContract(resource.ResourceLinkKind, {
    Transcript: 'transcript',
    Audio: 'audio',
    Video: 'video',
    Ebook: 'ebook',
  });
});

test('roles preserve distinct administrative, leader and member identifiers', () => {
  assertEnumContract(Role, {
    SuperAdmin: 'super_admin',
    Admin: 'admin',
    GroupLeader: 'group_leader',
    Member: 'member',
  });
});
