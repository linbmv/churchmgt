<script setup lang="ts">
import type { ContactPhoneDto } from '@pacams/shared';
import { Role } from '@pacams/shared';
import {
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Button as VanButton,
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Tab as VanTab,
  Tabs as VanTabs,
  showConfirmDialog,
} from 'vant';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { hasPrivateContactDetails, maskPhone, useContactPrivacy } from '@/composables/contacts';
import { useAuthStore } from '@/stores/auth';
import { useContactsStore } from '@/stores/contacts';
import { notifyError, notifySuccess } from '@/utils/feedback';

import MobileFamilyPanel from '../family/MobileFamilyPanel.vue';
import MobileVisitTimeline from '../visits/MobileVisitTimeline.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const contactsStore = useContactsStore();
const activeTab = computed({
  get: () => String(route.query.tab ?? 'basic'),
  set: (tab: string) => {
    void router.replace({ query: { ...route.query, tab } });
  },
});
const contactId = computed(() => String(route.params.id ?? ''));
const contact = computed(() => contactsStore.selectedContact);
const deleting = ref(false);
const canManageContacts = computed(() =>
  authStore.user?.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  ),
);
const privateProfile = computed(() => {
  const value = contact.value;
  return value && hasPrivateContactDetails(value) ? value.privateProfile : null;
});
const phones = computed(() => {
  const value = contact.value;
  return value && hasPrivateContactDetails(value) ? value.phones : [];
});
const fullAddress = computed(() => {
  const profile = privateProfile.value;
  return [profile?.address, profile?.addressDetail]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ');
});
const personTypeLabel = computed(() =>
  contact.value?.personType === 'gospel_friend' ? '福音朋友' : '正式圣徒',
);
const genderLabel = computed(() => {
  if (contact.value?.gender === 'male') return '男';
  if (contact.value?.gender === 'female') return '女';
  return '未填写';
});
const groupLabel = computed(() => {
  const names = contact.value?.groups.map((group) => group.name) ?? [];
  return names.length > 0 ? names.join('、') : '未分组';
});

const {
  canRevealPhone,
  dialablePhone,
  displayPhone,
  hasRevealedPhone,
  revealingPhone,
  revealPhone,
} = useContactPrivacy(contact, (field) => contactsStore.revealField(contactId.value, field));

const navigationTimers = new Set<number>();

function goBack(): void {
  void router.push({ name: 'mobile-contacts' });
}

function editContact(): void {
  void router.push({ name: 'mobile-contact-edit', params: { id: contactId.value } });
}

async function handleRevealPhone(): Promise<void> {
  try {
    await revealPhone();
  } catch {
    return;
  }
}

async function callContact(): Promise<void> {
  let phone = dialablePhone.value;
  if (!phone && canRevealPhone.value) {
    try {
      phone = await revealPhone();
    } catch {
      return;
    }
  }
  if (!phone) {
    notifyError('暂无可拨打的电话号码');
    return;
  }

  window.location.href = `tel:${phone.replace(/[^+\d]/g, '')}`;
}

function scheduleNavigationFallback(callback: () => void): void {
  const timer = window.setTimeout(() => {
    navigationTimers.delete(timer);
    if (document.visibilityState === 'visible') callback();
  }, 850);
  navigationTimers.add(timer);
}

function navigateToAddress(): void {
  const address = fullAddress.value;
  if (!address) {
    notifyError('暂无可导航的地址');
    return;
  }

  const encodedAddress = encodeURIComponent(address);
  const nativeUris = [
    `geo:0,0?q=${encodedAddress}`,
    `androidamap://route?sourceApplication=PACAMS&dname=${encodedAddress}&dev=0&t=0`,
    `baidumap://map/direction?destination=${encodedAddress}&mode=driving&coord_type=gcj02`,
  ];
  let index = 0;

  const openNext = (): void => {
    const uri = nativeUris[index];
    index += 1;
    if (uri) {
      window.location.href = uri;
      scheduleNavigationFallback(openNext);
      return;
    }

    window.location.href = `https://uri.amap.com/navigation?to=,,${encodedAddress}&mode=car&callnative=1`;
  };

  openNext();
}

function fallbackCopy(value: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  return copied;
}

async function copyAddress(): Promise<void> {
  const address = fullAddress.value;
  if (!address) {
    notifyError('暂无可复制的地址');
    return;
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(address);
    } else if (!fallbackCopy(address)) {
      throw new Error('COPY_FAILED');
    }
    notifySuccess('地址已复制');
  } catch {
    notifyError('复制失败，请长按地址复制');
  }
}

function getPhoneDisplay(phone: ContactPhoneDto): string {
  if (phone.isPrimary && hasRevealedPhone.value) return displayPhone.value ?? '暂无电话';
  return maskPhone(phone.phone) ?? '暂无电话';
}

async function deleteContact(): Promise<void> {
  try {
    await showConfirmDialog({
      title: '移至回收站',
      message: `确认移除“${contact.value?.displayName ?? '该联系人'}”吗？30 天内可从回收站恢复。`,
      confirmButtonText: '确认移除',
      cancelButtonText: '取消',
      confirmButtonColor: 'var(--color-danger)',
    });
  } catch {
    return;
  }

  deleting.value = true;
  try {
    await contactsStore.deleteContact(contactId.value);
    notifySuccess('联系人已移至回收站');
    await router.replace({ name: 'mobile-contacts' });
  } finally {
    deleting.value = false;
  }
}

watch(
  contactId,
  (id) => {
    if (!id) return;
    void contactsStore.loadContact(id).catch(() => undefined);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  navigationTimers.forEach((timer) => window.clearTimeout(timer));
  navigationTimers.clear();
});
</script>

<template>
  <main class="mobile-contact-detail">
    <van-nav-bar title="联系人详情" left-arrow safe-area-inset-top @click-left="goBack">
      <template #right>
        <button
          v-if="canManageContacts"
          class="mobile-contact-detail__edit"
          type="button"
          @click="editContact"
        >
          编辑
        </button>
      </template>
    </van-nav-bar>

    <div v-if="contactsStore.detailLoading" class="mobile-contact-detail__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载联系人</van-loading>
    </div>

    <template v-else-if="contact">
      <section class="contact-overview" aria-labelledby="contact-name">
        <div class="contact-overview__identity">
          <span class="contact-overview__avatar" aria-hidden="true">
            {{ contact.displayName.trim().charAt(0) || '人' }}
          </span>
          <div>
            <h1 id="contact-name">{{ contact.displayName }}</h1>
            <p>{{ personTypeLabel }} · {{ groupLabel }}</p>
          </div>
        </div>

        <div class="contact-overview__phone">
          <span>{{ displayPhone || '暂无电话' }}</span>
          <button
            v-if="canRevealPhone"
            class="contact-overview__reveal"
            type="button"
            :disabled="revealingPhone"
            :aria-label="revealingPhone ? '正在查看电话号码' : '查看完整电话号码'"
            @click="handleRevealPhone"
          >
            <van-loading v-if="revealingPhone" size="22" />
            <van-icon v-else name="eye-o" size="25" />
          </button>
        </div>
        <p class="contact-overview__address">{{ fullAddress || '暂无地址' }}</p>

        <div class="contact-overview__actions">
          <button type="button" @click="callContact">
            <van-icon name="phone-o" size="25" />
            <span>一键拨号</span>
          </button>
          <button type="button" :disabled="!fullAddress" @click="navigateToAddress">
            <van-icon name="location-o" size="25" />
            <span>地图导航</span>
          </button>
          <button type="button" :disabled="!fullAddress" @click="copyAddress">
            <van-icon name="records-o" size="25" />
            <span>复制地址</span>
          </button>
        </div>
      </section>

      <van-tabs v-model:active="activeTab" class="mobile-contact-detail__tabs" sticky>
        <van-tab title="基本信息" name="basic">
          <van-cell-group class="contact-info">
            <van-cell title="身份" :value="personTypeLabel" />
            <van-cell title="性别" :value="genderLabel" />
            <van-cell title="出生日期" :value="privateProfile?.birthDate || '未填写'" />
            <van-cell title="邮箱" :value="privateProfile?.email || '未填写'" />
            <van-cell title="分组" :value="groupLabel" />
            <van-cell
              v-for="phone in phones"
              :key="phone.id"
              :title="phone.isPrimary ? `${phone.label || '手机'}（主号）` : phone.label || '手机'"
              :value="getPhoneDisplay(phone)"
            />
            <van-cell title="地址" :label="fullAddress || '未填写'" />
          </van-cell-group>
          <div v-if="canManageContacts" class="contact-info__danger">
            <van-button
              block
              plain
              type="danger"
              :loading="deleting"
              loading-text="正在移除"
              @click="deleteContact"
            >
              移至回收站
            </van-button>
          </div>
        </van-tab>
        <van-tab title="家庭关系" name="family">
          <mobile-family-panel :person-id="contactId" :person-name="contact.displayName" />
        </van-tab>
        <van-tab title="聚会光景" name="meetings">
          <van-empty image-size="88" description="暂无聚会光景记录" />
        </van-tab>
        <van-tab title="探访记录" name="visits">
          <mobile-visit-timeline :person-id="contactId" :person-name="contact.displayName" />
        </van-tab>
      </van-tabs>
    </template>

    <van-empty v-else class="mobile-contact-detail__missing" description="联系人不存在">
      <button class="mobile-contact-detail__back" type="button" @click="goBack">
        返回联系人列表
      </button>
    </van-empty>
  </main>
</template>

<style scoped>
.mobile-contact-detail {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-canvas);
  flex-direction: column;
}

.mobile-contact-detail :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-contact-detail :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-contact-detail__edit {
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  font-weight: 700;
}

.mobile-contact-detail__loading,
.mobile-contact-detail__missing {
  display: grid;
  flex: 1;
  place-items: center;
}

.mobile-contact-detail__loading :deep(.van-loading__text),
.mobile-contact-detail__missing :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

.contact-overview {
  position: relative;
  z-index: 2;
  flex: none;
  padding: 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: 0 4px 12px rgb(31 41 55 / 7%);
}

.contact-overview__identity {
  display: flex;
  align-items: center;
  gap: 14px;
}

.contact-overview__avatar {
  display: grid;
  width: 58px;
  height: 58px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 25px;
  font-weight: 700;
  place-items: center;
}

.contact-overview h1,
.contact-overview p {
  margin: 0;
}

.contact-overview h1 {
  font-size: 24px;
  line-height: 1.35;
}

.contact-overview__identity p,
.contact-overview__address {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.contact-overview__phone {
  display: flex;
  min-height: var(--touch-target-size);
  align-items: center;
  margin-top: 8px;
  color: var(--color-brand-active);
  font-size: 20px;
  font-weight: 700;
}

.contact-overview__reveal {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  margin-left: 4px;
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.contact-overview__address {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.contact-overview__actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}

.contact-overview__actions button {
  display: flex;
  min-width: 0;
  min-height: 56px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 4px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-brand-active);
  flex-direction: column;
  font-size: 15px;
  font-weight: 700;
}

.contact-overview__actions button:active:not(:disabled) {
  background: #e0f2ea;
}

.contact-overview__actions button:disabled {
  border-color: var(--color-border);
  color: #98a2b3;
}

.mobile-contact-detail__tabs {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.mobile-contact-detail__tabs :deep(.van-tabs__wrap) {
  flex: none;
}

.mobile-contact-detail__tabs :deep(.van-tab) {
  min-height: var(--touch-target-size);
  padding: 0 8px;
  font-size: 15px;
}

.mobile-contact-detail__tabs :deep(.van-tab--active) {
  color: var(--color-brand-active);
  font-weight: 700;
}

.mobile-contact-detail__tabs :deep(.van-tabs__line) {
  background: var(--color-brand);
}

.mobile-contact-detail__tabs :deep(.van-tabs__content) {
  overflow-y: auto;
  min-height: 0;
  flex: 1;
  -webkit-overflow-scrolling: touch;
}

.mobile-contact-detail__tabs :deep(.van-tab__panel) {
  min-height: 100%;
  padding-bottom: 28px;
}

.contact-info {
  background: var(--color-surface);
}

.contact-info :deep(.van-cell) {
  padding: 14px 16px;
}

.contact-info :deep(.van-cell__title) {
  flex: 0 0 6.5em;
}

.contact-info :deep(.van-cell__value),
.contact-info :deep(.van-cell__label) {
  color: var(--color-text);
  font-size: 16px;
  overflow-wrap: anywhere;
}

.contact-info__danger {
  padding: 24px 16px 8px;
}

.contact-info__danger :deep(.van-button) {
  min-height: 52px;
  font-weight: 700;
}

.mobile-contact-detail__tabs :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

.mobile-contact-detail__back {
  min-height: var(--touch-target-size);
  padding: 8px 18px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-brand-active);
}

@media (max-height: 700px) {
  .contact-overview {
    padding-top: 10px;
    padding-bottom: 10px;
  }

  .contact-overview__avatar {
    width: 48px;
    height: 48px;
    font-size: 21px;
  }

  .contact-overview__phone {
    margin-top: 2px;
  }

  .contact-overview__actions {
    margin-top: 8px;
  }
}
</style>
