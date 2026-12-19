<script setup lang="ts">
import { Empty as VanEmpty, Icon as VanIcon, NavBar as VanNavBar } from 'vant';

import { useAuth } from '@/composables/useAuth';
import { useHome } from '@/composables/useHome';
import type { QuickActionKey } from '@/composables/useHome';

const { logout } = useAuth();
const { greeting, openPlaceholder, quickActions } = useHome();

const actionIcons: Record<QuickActionKey, string> = {
  contacts: 'friends-o',
  'check-in': 'passed',
  visits: 'records-o',
};
</script>

<template>
  <main class="mobile-home min-h-screen pb-8">
    <van-nav-bar class="mobile-home__nav" safe-area-inset-top>
      <template #title>
        <span class="mobile-home__brand">泛亚聚会管理</span>
      </template>
      <template #right>
        <button class="mobile-home__logout" type="button" @click="logout">退出</button>
      </template>
    </van-nav-bar>

    <header class="mobile-home__header px-5 pb-7 pt-6">
      <p>平安</p>
      <h1>{{ greeting }}</h1>
    </header>

    <section class="mobile-home__shortcuts px-5 py-6" aria-labelledby="quick-actions-title">
      <h2 id="quick-actions-title">快捷入口</h2>
      <div class="mobile-home__grid">
        <template v-for="action in quickActions" :key="action.key">
          <router-link
            v-if="action.key === 'contacts' || action.key === 'check-in' || action.key === 'visits'"
            class="mobile-home__action"
            :class="`mobile-home__action--${action.key}`"
            :to="{
              name:
                action.key === 'contacts'
                  ? 'mobile-contacts'
                  : action.key === 'visits'
                    ? 'mobile-visits'
                    : 'mobile-meetings',
            }"
          >
            <span class="mobile-home__action-icon" aria-hidden="true">
              <van-icon :name="actionIcons[action.key]" size="30" />
            </span>
            <span>{{ action.label }}</span>
          </router-link>
          <button
            v-else
            class="mobile-home__action"
            :class="`mobile-home__action--${action.key}`"
            type="button"
            @click="openPlaceholder(action.label)"
          >
            <span class="mobile-home__action-icon" aria-hidden="true">
              <van-icon :name="actionIcons[action.key]" size="30" />
            </span>
            <span>{{ action.label }}</span>
          </button>
        </template>
        <router-link
          class="mobile-home__action mobile-home__action--resources"
          :to="{ name: 'mobile-resources' }"
        >
          <span class="mobile-home__action-icon" aria-hidden="true">
            <van-icon name="description" size="30" />
          </span>
          <span>资源库</span>
        </router-link>
        <router-link
          class="mobile-home__action mobile-home__action--schedules"
          :to="{ name: 'mobile-schedules' }"
        >
          <span class="mobile-home__action-icon" aria-hidden="true">
            <van-icon name="calendar-o" size="30" />
          </span>
          <span>我的服侍</span>
        </router-link>
        <router-link
          class="mobile-home__action mobile-home__action--prayer"
          :to="{ name: 'mobile-prayer' }"
        >
          <span class="mobile-home__action-icon" aria-hidden="true">
            <van-icon name="like-o" size="30" />
          </span>
          <span>代祷墙</span>
        </router-link>
        <router-link
          class="mobile-home__action mobile-home__action--notify"
          :to="{ name: 'mobile-notify' }"
        >
          <span class="mobile-home__action-icon" aria-hidden="true">
            <van-icon name="bell" size="30" />
          </span>
          <span>通知中心</span>
        </router-link>
        <router-link
          class="mobile-home__action mobile-home__action--settings"
          :to="{ name: 'mobile-settings' }"
        >
          <span class="mobile-home__action-icon" aria-hidden="true">
            <van-icon name="setting-o" size="30" />
          </span>
          <span>设置</span>
        </router-link>
      </div>
    </section>

    <section class="mobile-home__pending px-5 py-6" aria-labelledby="pending-title">
      <h2 id="pending-title">接下来的安排</h2>
      <van-empty image-size="92" description="暂无待办事项" />
    </section>
  </main>
</template>

<style scoped>
.mobile-home {
  background: var(--color-canvas);
}

.mobile-home__nav {
  --van-nav-bar-background: var(--color-brand-active);
  --van-nav-bar-title-text-color: #ffffff;
}

.mobile-home__nav :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-home__brand {
  font-size: var(--app-font-size);
  font-weight: 700;
}

.mobile-home__logout {
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: #ffffff;
  font-weight: 600;
}

.mobile-home__header {
  background: var(--color-brand-active);
  color: #ffffff;
}

.mobile-home__header p,
.mobile-home__header h1 {
  margin: 0;
}

.mobile-home__header p {
  color: rgb(255 255 255 / 72%);
  font-size: var(--font-size-standard);
}

.mobile-home__header h1 {
  margin-top: 2px;
  font-size: 27px;
  line-height: 1.4;
}

.mobile-home__shortcuts,
.mobile-home__pending {
  background: var(--color-surface);
}

.mobile-home__shortcuts h2,
.mobile-home__pending h2 {
  margin: 0 0 16px;
  font-size: 21px;
  line-height: 1.4;
}

.mobile-home__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.mobile-home__action {
  display: flex;
  min-width: 0;
  min-height: 112px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 6px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--color-text);
  flex-direction: column;
  font-weight: 700;
  text-decoration: none;
}

.mobile-home__action:active {
  background: #f2f5f4;
}

.mobile-home__action > span:last-child {
  max-width: 100%;
  overflow-wrap: anywhere;
  line-height: 1.35;
  text-align: center;
}

.mobile-home__action-icon {
  display: grid;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  place-items: center;
}

.mobile-home__action--contacts .mobile-home__action-icon {
  background: #e0f2ea;
  color: var(--color-brand);
}

.mobile-home__action--check-in .mobile-home__action-icon {
  background: #fff1d9;
  color: #a85f12;
}

.mobile-home__action--visits .mobile-home__action-icon {
  background: #fce7e7;
  color: var(--color-danger);
}

.mobile-home__action--resources .mobile-home__action-icon {
  background: #e8eef9;
  color: #315a91;
}

.mobile-home__action--notify .mobile-home__action-icon {
  background: #fff1d9;
  color: #99550e;
}

.mobile-home__action--schedules .mobile-home__action-icon {
  background: #e9f0ff;
  color: #365f9c;
}

.mobile-home__action--prayer .mobile-home__action-icon {
  background: #f8e8f0;
  color: #9a3f68;
}

.mobile-home__action--settings .mobile-home__action-icon {
  background: #eceff1;
  color: #455a64;
}

.mobile-home__pending {
  margin-top: 12px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
}

.mobile-home__pending :deep(.van-empty) {
  padding: 8px 0 4px;
}

.mobile-home__pending :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

@media (max-width: 360px) {
  .mobile-home__grid {
    gap: 8px;
  }

  .mobile-home__action {
    padding-right: 2px;
    padding-left: 2px;
  }
}
</style>
