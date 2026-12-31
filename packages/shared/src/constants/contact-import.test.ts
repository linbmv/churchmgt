// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import assert from 'node:assert/strict';
// @ts-ignore -- Node supplies this built-in; shared deliberately has no @types/node.
import test from 'node:test';
// @ts-ignore -- Node 24 requires .ts paths; keep the production tsconfig unchanged.
import * as contactImport from './contact-import.ts';

const {
  CONTACT_IMPORT_COLUMN_MAP,
  CONTACT_IMPORT_FIELD_HEADER_MAP,
  ContactImportField,
  DuplicateDetectionRule,
} = contactImport;

test('contact import exposes every supported field exactly once', () => {
  assert.deepEqual(ContactImportField, {
    DisplayName: 'displayName',
    Gender: 'gender',
    PersonType: 'personType',
    BirthDate: 'birthDate',
    Phone: 'phone',
    PhoneLabel: 'phoneLabel',
    Email: 'email',
    Address: 'address',
    AddressDetail: 'addressDetail',
    GroupNames: 'groupNames',
    BaptismDate: 'baptismDate',
    SalvationSummary: 'salvationSummary',
    SpiritualStatus: 'spiritualStatus',
    Notes: 'notes',
  });
  const fields = Object.values(ContactImportField);
  assert.equal(new Set(fields).size, fields.length);
  for (const [key, field] of Object.entries(ContactImportField)) {
    assert.equal(field, key.charAt(0).toLowerCase() + key.slice(1));
  }
});

test('spreadsheet headers map to the complete import field set without aliases', () => {
  assert.deepEqual(CONTACT_IMPORT_COLUMN_MAP, {
    姓名: 'displayName',
    性别: 'gender',
    联系人类型: 'personType',
    出生日期: 'birthDate',
    手机号: 'phone',
    手机标签: 'phoneLabel',
    邮箱: 'email',
    住址: 'address',
    详细地址: 'addressDetail',
    分组: 'groupNames',
    受浸日期: 'baptismDate',
    得救见证: 'salvationSummary',
    灵命状态: 'spiritualStatus',
    备注: 'notes',
  });
  const mappedFields = Object.values(CONTACT_IMPORT_COLUMN_MAP);
  assert.equal(new Set(mappedFields).size, mappedFields.length);
  assert.deepEqual(mappedFields.sort(), Object.values(ContactImportField).sort());
});

test('import and template header maps are exact inverses covering every field', () => {
  assert.deepEqual(
    Object.keys(CONTACT_IMPORT_FIELD_HEADER_MAP).sort(),
    Object.values(ContactImportField).sort(),
  );
  const headers = Object.values(CONTACT_IMPORT_FIELD_HEADER_MAP);
  assert.equal(new Set(headers).size, headers.length);
  assert.deepEqual(headers.sort(), Object.keys(CONTACT_IMPORT_COLUMN_MAP).sort());

  for (const [header, field] of Object.entries(CONTACT_IMPORT_COLUMN_MAP)) {
    assert.equal(CONTACT_IMPORT_FIELD_HEADER_MAP[field], header);
  }
  for (const [field, header] of Object.entries(CONTACT_IMPORT_FIELD_HEADER_MAP)) {
    assert.equal(CONTACT_IMPORT_COLUMN_MAP[header], field);
  }
});

test('duplicate detection keeps name-only and name-with-birth-date rules distinct', () => {
  assert.deepEqual(DuplicateDetectionRule, {
    SameName: 'same_name',
    SameNameAndBirthDate: 'same_name_and_birth_date',
  });
  const rules = Object.values(DuplicateDetectionRule);
  assert.equal(new Set(rules).size, rules.length);
  for (const [key, rule] of Object.entries(DuplicateDetectionRule)) {
    assert.equal(rule, key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase());
  }
});
