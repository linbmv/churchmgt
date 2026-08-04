<script setup lang="ts">
import type {
  ContactPhoneDto,
  ContactPhoneInputDto,
  ContactPrivateInputDto,
  CreateContactRequestDto,
  PersonType,
  UpdateContactRequestDto,
} from '@pacams/shared';
import { PersonType as PersonTypeValue, Role } from '@pacams/shared';
import {
  Button as VanButton,
  Checkbox as VanCheckbox,
  CheckboxGroup as VanCheckboxGroup,
  Field as VanField,
  Form as VanForm,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Radio as VanRadio,
  RadioGroup as VanRadioGroup,
} from 'vant';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { hasPrivateContactDetails } from '@/composables/contacts';
import { useAuthStore } from '@/stores/auth';
import { useContactsStore } from '@/stores/contacts';
import { notifyError, notifySuccess } from '@/utils/feedback';

interface EditablePhone {
  key: number;
  id?: string;
  phone: string;
  label: string;
}

interface ContactFormState {
  displayName: string;
  personType: PersonType;
  gender: string;
  birthDate: string;
  email: string;
  address: string;
  addressDetail: string;
  phones: EditablePhone[];
  groupIds: string[];
  rowVersion: number;
}

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const contactsStore = useContactsStore();
const isEdit = computed(() => route.name === 'mobile-contact-edit');
const contactId = computed(() => String(route.params.id ?? ''));
const submitting = ref(false);
const initialising = ref(false);
const canManageContacts = computed(() =>
  authStore.user?.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  ),
);
const primaryPhoneKey = ref(1);
let nextPhoneKey = 2;

const form = reactive<ContactFormState>({
  displayName: '',
  personType: PersonTypeValue.Member,
  gender: '',
  birthDate: '',
  email: '',
  address: '',
  addressDetail: '',
  phones: [{ key: 1, phone: '', label: '手机' }],
  groupIds: [],
  rowVersion: 1,
});

const nameRules = [{ required: true, message: '请输入姓名' }];

function createEditablePhone(phone?: ContactPhoneDto): EditablePhone {
  const editable: EditablePhone = {
    key: nextPhoneKey,
    phone: phone?.phone ?? '',
    label: phone?.label ?? '手机',
  };
  nextPhoneKey += 1;
  if (phone?.id) editable.id = phone.id;
  return editable;
}

function resetForm(): void {
  nextPhoneKey = 2;
  primaryPhoneKey.value = 1;
  Object.assign(form, {
    displayName: '',
    personType: PersonTypeValue.Member,
    gender: '',
    birthDate: '',
    email: '',
    address: '',
    addressDetail: '',
    phones: [{ key: 1, phone: '', label: '手机' }],
    groupIds: [],
    rowVersion: 1,
  });
}

function addPhone(): void {
  const phone = createEditablePhone();
  form.phones.push(phone);
  if (!form.phones.some((item) => item.key === primaryPhoneKey.value && item.phone.trim())) {
    primaryPhoneKey.value = phone.key;
  }
}

function removePhone(key: number): void {
  const index = form.phones.findIndex((phone) => phone.key === key);
  if (index < 0) return;

  if (form.phones.length === 1) {
    const phone = form.phones[0];
    if (phone) {
      phone.phone = '';
      phone.label = '手机';
      delete phone.id;
      primaryPhoneKey.value = phone.key;
    }
    return;
  }

  form.phones.splice(index, 1);
  if (primaryPhoneKey.value === key) {
    primaryPhoneKey.value = form.phones[0]?.key ?? 0;
  }
}

function buildPhones(): ContactPhoneInputDto[] {
  const completedPhones = form.phones.filter((phone) => phone.phone.trim());
  const selectedPrimaryExists = completedPhones.some(
    (phone) => phone.key === primaryPhoneKey.value,
  );
  const effectivePrimaryKey = selectedPrimaryExists
    ? primaryPhoneKey.value
    : completedPhones[0]?.key;

  return completedPhones.map((phone) => {
    const input: ContactPhoneInputDto = {
      phone: phone.phone.trim(),
      label: phone.label.trim() || null,
      isPrimary: phone.key === effectivePrimaryKey,
    };
    if (phone.id) input.id = phone.id;
    return input;
  });
}

function buildPrivateProfile(): ContactPrivateInputDto | null {
  const profile: ContactPrivateInputDto = {
    birthDate: form.birthDate || null,
    email: form.email.trim() || null,
    address: form.address.trim() || null,
    addressDetail: form.addressDetail.trim() || null,
  };

  return Object.values(profile).some(Boolean) ? profile : null;
}

function hydrateForm(): void {
  const contact = contactsStore.selectedContact;
  if (!contact) return;

  form.displayName = contact.displayName;
  form.personType = contact.personType;
  form.gender = contact.gender ?? '';
  form.groupIds = contact.groups.map((group) => group.id);
  form.rowVersion = contact.rowVersion;

  if (!hasPrivateContactDetails(contact)) return;

  const profile = contact.privateProfile;
  form.birthDate = profile?.birthDate ?? '';
  form.email = profile?.email ?? '';
  form.address = profile?.address ?? '';
  form.addressDetail = profile?.addressDetail ?? '';

  if (contact.phones.length === 0) {
    form.phones = [{ key: 1, phone: '', label: '手机' }];
    primaryPhoneKey.value = 1;
    nextPhoneKey = 2;
    return;
  }

  nextPhoneKey = 1;
  form.phones = contact.phones.map((phone) => createEditablePhone(phone));
  const primaryIndex = contact.phones.findIndex((phone) => phone.isPrimary);
  primaryPhoneKey.value = form.phones[Math.max(primaryIndex, 0)]?.key ?? form.phones[0]?.key ?? 0;
}

async function initialise(): Promise<void> {
  resetForm();
  if (!canManageContacts.value) {
    notifyError('当前账号无权编辑联系人');
    await router.replace({ name: 'mobile-contacts' });
    return;
  }
  void contactsStore.loadGroups().catch(() => undefined);
  if (!isEdit.value || !contactId.value) return;

  initialising.value = true;
  try {
    await contactsStore.loadContact(contactId.value);
    hydrateForm();
  } catch {
    return;
  } finally {
    initialising.value = false;
  }
}

function goBack(): void {
  if (isEdit.value && contactId.value) {
    void router.push({ name: 'mobile-contact-detail', params: { id: contactId.value } });
    return;
  }
  void router.push({ name: 'mobile-contacts' });
}

async function handleSubmit(): Promise<void> {
  if (submitting.value) return;

  submitting.value = true;
  try {
    const commonInput = {
      displayName: form.displayName.trim(),
      gender: form.gender || null,
      personType: form.personType,
      phones: buildPhones(),
      privateProfile: buildPrivateProfile(),
      groupIds: [...form.groupIds],
    };

    if (isEdit.value) {
      const input: UpdateContactRequestDto = {
        ...commonInput,
        row_version: form.rowVersion,
      };
      const saved = await contactsStore.updateContact(contactId.value, input);
      notifySuccess('联系人已更新');
      await router.replace({ name: 'mobile-contact-detail', params: { id: saved.id } });
      return;
    }

    const input: CreateContactRequestDto = commonInput;
    const saved = await contactsStore.createContact(input);
    notifySuccess('联系人已新增');
    await router.replace({ name: 'mobile-contact-detail', params: { id: saved.id } });
  } finally {
    submitting.value = false;
  }
}

watch(
  [isEdit, contactId],
  () => {
    void initialise();
  },
  { immediate: true },
);
</script>

<template>
  <main class="mobile-contact-form">
    <van-nav-bar
      :title="isEdit ? '编辑联系人' : '新增联系人'"
      left-arrow
      safe-area-inset-top
      @click-left="goBack"
    />

    <div v-if="initialising" class="mobile-contact-form__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载联系人</van-loading>
    </div>

    <van-form
      v-else
      class="mobile-contact-form__body"
      validate-trigger="onSubmit"
      @submit="handleSubmit"
    >
      <section class="form-section" aria-labelledby="contact-basic-title">
        <h2 id="contact-basic-title">基本信息</h2>
        <van-field
          v-model="form.displayName"
          name="displayName"
          label="姓名"
          placeholder="请输入姓名"
          maxlength="50"
          clearable
          required
          :rules="nameRules"
        />

        <div class="form-control-row">
          <span class="form-control-row__label">身份</span>
          <van-radio-group v-model="form.personType" class="form-options" direction="horizontal">
            <van-radio :name="PersonTypeValue.Member">正式圣徒</van-radio>
            <van-radio :name="PersonTypeValue.GospelFriend">福音朋友</van-radio>
          </van-radio-group>
        </div>

        <div class="form-control-row">
          <span class="form-control-row__label">性别</span>
          <van-radio-group v-model="form.gender" class="form-options" direction="horizontal">
            <van-radio name="">未填写</van-radio>
            <van-radio name="male">男</van-radio>
            <van-radio name="female">女</van-radio>
          </van-radio-group>
        </div>

        <van-field v-model="form.birthDate" name="birthDate" type="date" label="出生日期" />
        <van-field
          v-model="form.email"
          name="email"
          type="email"
          label="邮箱"
          placeholder="可选"
          maxlength="120"
          clearable
        />
        <van-field
          v-model="form.address"
          name="address"
          label="住址"
          placeholder="街道、小区或地区"
          maxlength="160"
          clearable
        />
        <van-field
          v-model="form.addressDetail"
          name="addressDetail"
          label="详细地址"
          placeholder="楼栋、门牌等，可选"
          maxlength="160"
          clearable
        />
      </section>

      <section class="form-section" aria-labelledby="contact-phone-title">
        <div class="form-section__heading">
          <h2 id="contact-phone-title">电话号码</h2>
          <span>可添加多个</span>
        </div>

        <van-radio-group v-model="primaryPhoneKey" class="phone-list">
          <div v-for="phone in form.phones" :key="phone.key" class="phone-editor">
            <van-field
              v-model="phone.phone"
              :name="`phone-${phone.key}`"
              type="tel"
              label="号码"
              placeholder="可选"
              maxlength="24"
              clearable
            />
            <van-field
              v-model="phone.label"
              :name="`phone-label-${phone.key}`"
              label="标签"
              placeholder="例如：手机、家庭"
              maxlength="20"
              clearable
            />
            <div class="phone-editor__actions">
              <van-radio :name="phone.key">设为主号</van-radio>
              <button type="button" aria-label="删除这个电话号码" @click="removePhone(phone.key)">
                <van-icon name="delete-o" size="24" />
              </button>
            </div>
          </div>
        </van-radio-group>

        <van-button
          class="add-phone"
          block
          plain
          icon="plus"
          type="primary"
          native-type="button"
          @click="addPhone"
        >
          添加电话号码
        </van-button>
      </section>

      <section class="form-section" aria-labelledby="contact-group-title">
        <div class="form-section__heading">
          <h2 id="contact-group-title">所属分组</h2>
          <span>可多选</span>
        </div>
        <van-checkbox-group v-model="form.groupIds" class="group-options">
          <van-checkbox v-for="group in contactsStore.flatGroups" :key="group.id" :name="group.id">
            {{ group.name }}
          </van-checkbox>
        </van-checkbox-group>
        <p v-if="contactsStore.flatGroups.length === 0" class="group-options__empty">
          暂无可选分组
        </p>
      </section>

      <div class="mobile-contact-form__footer">
        <van-button
          block
          type="primary"
          native-type="submit"
          :loading="submitting"
          loading-text="正在保存"
        >
          {{ isEdit ? '保存修改' : '新增联系人' }}
        </van-button>
      </div>
    </van-form>
  </main>
</template>

<style scoped>
.mobile-contact-form {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
}

.mobile-contact-form :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-contact-form :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-contact-form__loading {
  display: grid;
  min-height: calc(100dvh - 52px);
  place-items: center;
}

.mobile-contact-form__loading :deep(.van-loading__text) {
  font-size: var(--font-size-standard);
}

.mobile-contact-form__body {
  padding: 12px 0 calc(28px + env(safe-area-inset-bottom));
}

.form-section {
  margin-bottom: 12px;
  padding: 16px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.form-section h2 {
  margin: 0 0 12px;
  font-size: 20px;
  line-height: 1.4;
}

.form-section__heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.form-section__heading span {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.form-section :deep(.van-field) {
  padding: 12px 0;
  border-bottom: 1px solid var(--color-border);
}

.form-section :deep(.van-field__label) {
  width: 5.5em;
  color: var(--color-text);
}

.form-control-row {
  display: flex;
  min-height: 58px;
  align-items: center;
  border-bottom: 1px solid var(--color-border);
}

.form-control-row__label {
  width: 5.5em;
  flex: none;
}

.form-options {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  gap: 4px 16px;
}

.form-options :deep(.van-radio) {
  min-height: var(--touch-target-size);
}

.phone-list {
  display: grid;
  gap: 12px;
}

.phone-editor {
  overflow: hidden;
  padding: 0 12px 6px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
}

.phone-editor__actions {
  display: flex;
  min-height: var(--touch-target-size);
  align-items: center;
  justify-content: space-between;
}

.phone-editor__actions :deep(.van-radio) {
  min-height: var(--touch-target-size);
}

.phone-editor__actions button {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-danger);
  place-items: center;
}

.add-phone {
  min-height: 52px;
  margin-top: 14px;
  border-color: var(--color-brand);
  color: var(--color-brand-active);
  font-weight: 700;
}

.group-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.group-options :deep(.van-checkbox) {
  min-width: 0;
  min-height: var(--touch-target-size);
  padding: 4px 8px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.group-options :deep(.van-checkbox__label) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-options__empty {
  margin: 4px 0 0;
  color: var(--color-text-secondary);
}

.mobile-contact-form__footer {
  padding: 8px 16px 0;
}

.mobile-contact-form__footer :deep(.van-button) {
  min-height: 54px;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}

@media (max-width: 360px) {
  .group-options {
    grid-template-columns: 1fr;
  }

  .form-options {
    column-gap: 10px;
  }
}
</style>
