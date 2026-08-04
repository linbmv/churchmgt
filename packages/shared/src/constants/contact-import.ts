export const ContactImportField = {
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
} as const;

export type ContactImportField = (typeof ContactImportField)[keyof typeof ContactImportField];

export const CONTACT_IMPORT_COLUMN_MAP = {
  姓名: ContactImportField.DisplayName,
  性别: ContactImportField.Gender,
  联系人类型: ContactImportField.PersonType,
  出生日期: ContactImportField.BirthDate,
  手机号: ContactImportField.Phone,
  手机标签: ContactImportField.PhoneLabel,
  邮箱: ContactImportField.Email,
  住址: ContactImportField.Address,
  详细地址: ContactImportField.AddressDetail,
  分组: ContactImportField.GroupNames,
  受浸日期: ContactImportField.BaptismDate,
  得救见证: ContactImportField.SalvationSummary,
  灵命状态: ContactImportField.SpiritualStatus,
  备注: ContactImportField.Notes,
} as const satisfies Record<string, ContactImportField>;

export const CONTACT_IMPORT_FIELD_HEADER_MAP = {
  [ContactImportField.DisplayName]: '姓名',
  [ContactImportField.Gender]: '性别',
  [ContactImportField.PersonType]: '联系人类型',
  [ContactImportField.BirthDate]: '出生日期',
  [ContactImportField.Phone]: '手机号',
  [ContactImportField.PhoneLabel]: '手机标签',
  [ContactImportField.Email]: '邮箱',
  [ContactImportField.Address]: '住址',
  [ContactImportField.AddressDetail]: '详细地址',
  [ContactImportField.GroupNames]: '分组',
  [ContactImportField.BaptismDate]: '受浸日期',
  [ContactImportField.SalvationSummary]: '得救见证',
  [ContactImportField.SpiritualStatus]: '灵命状态',
  [ContactImportField.Notes]: '备注',
} as const satisfies Record<ContactImportField, string>;

export const DuplicateDetectionRule = {
  SameName: 'same_name',
  SameNameAndBirthDate: 'same_name_and_birth_date',
} as const;

export type DuplicateDetectionRule =
  (typeof DuplicateDetectionRule)[keyof typeof DuplicateDetectionRule];
