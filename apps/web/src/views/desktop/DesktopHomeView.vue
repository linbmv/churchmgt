<script setup lang="ts">
import {
  BarChartOutlined,
  CalendarOutlined,
  ContactsOutlined,
  HomeOutlined,
  LogoutOutlined,
  SettingOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons-vue';
import {
  Button as AButton,
  Empty as AEmpty,
  Layout as ALayout,
  LayoutContent as ALayoutContent,
  LayoutHeader as ALayoutHeader,
  LayoutSider as ALayoutSider,
  Menu as AMenu,
  MenuItem as AMenuItem,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { useAuth } from '@/composables/useAuth';
import { useHome } from '@/composables/useHome';
import { useAuthStore } from '@/stores/auth';
import ReminderBell from '@/views/mobile/notify/ReminderBell.vue';

const { logout } = useAuth();
const { greeting, openPlaceholder } = useHome();
const router = useRouter();
const authStore = useAuthStore();
const canManageSystem = computed(() =>
  Boolean(authStore.user?.roles.some((role) => role === 'super_admin' || role === 'admin')),
);

function handleMenuClick(info: { key: string | number }): void {
  if (info.key === '联系人管理') {
    void router.push({ name: 'desktop-contacts' });
    return;
  }
  if (info.key === 'system') {
    void router.push({ name: 'desktop-system-trash' });
    return;
  }
  if (info.key !== 'home') {
    openPlaceholder(String(info.key));
  }
}
</script>

<template>
  <a-layout class="desktop-home">
    <a-layout-sider class="desktop-home__sider" :width="232" :trigger="null">
      <div class="desktop-home__brand">
        <img src="/favicon.svg" alt="" width="38" height="38" />
        <span>泛亚聚会管理</span>
      </div>

      <a-menu theme="dark" mode="inline" :selected-keys="['home']" @click="handleMenuClick">
        <a-menu-item key="home">
          <home-outlined />
          <span>首页</span>
        </a-menu-item>
        <a-menu-item key="联系人管理">
          <contacts-outlined />
          <span>联系人管理</span>
        </a-menu-item>
        <a-menu-item key="分组管理">
          <team-outlined />
          <span>分组管理</span>
        </a-menu-item>
        <a-menu-item key="聚会管理">
          <calendar-outlined />
          <span>聚会管理</span>
        </a-menu-item>
        <a-menu-item key="探访管理">
          <usergroup-add-outlined />
          <span>探访管理</span>
        </a-menu-item>
        <a-menu-item key="统计报表">
          <bar-chart-outlined />
          <span>统计报表</span>
        </a-menu-item>
        <a-menu-item v-if="canManageSystem" key="system">
          <setting-outlined />
          <span>系统管理</span>
        </a-menu-item>
      </a-menu>
    </a-layout-sider>

    <a-layout>
      <a-layout-header class="desktop-home__topbar">
        <span>首页</span>
        <div class="desktop-home__topbar-actions">
          <reminder-bell />
          <a-tooltip title="退出登录">
            <a-button type="text" shape="circle" aria-label="退出登录" @click="logout">
              <template #icon><logout-outlined /></template>
            </a-button>
          </a-tooltip>
        </div>
      </a-layout-header>

      <a-layout-content class="desktop-home__content">
        <header class="desktop-home__heading">
          <p>工作台</p>
          <h1>{{ greeting }}</h1>
        </header>

        <section class="desktop-home__summary" aria-label="今日概览">
          <article>
            <span>联系人</span>
            <strong>--</strong>
          </article>
          <article>
            <span>本周聚会</span>
            <strong>--</strong>
          </article>
          <article>
            <span>待跟进</span>
            <strong>--</strong>
          </article>
        </section>

        <section class="desktop-home__pending" aria-labelledby="desktop-pending-title">
          <h2 id="desktop-pending-title">待办事项</h2>
          <a-empty description="暂无待办事项" />
        </section>
      </a-layout-content>
    </a-layout>
  </a-layout>
</template>

<style scoped>
.desktop-home {
  min-height: 100vh;
}

.desktop-home__sider {
  background: #153a32;
}

.desktop-home__brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 68px;
  padding: 0 18px;
  border-bottom: 1px solid rgb(255 255 255 / 12%);
  color: #ffffff;
  font-size: 17px;
  font-weight: 700;
  white-space: nowrap;
}

.desktop-home__brand img {
  flex: none;
  border-radius: 8px;
}

.desktop-home__sider :deep(.ant-menu-dark) {
  padding: 12px 8px;
  background: #153a32;
}

.desktop-home__sider :deep(.ant-menu-item) {
  min-height: 44px;
  margin: 4px 0;
  border-radius: 6px;
  font-size: 15px;
  line-height: 44px;
}

.desktop-home__sider :deep(.ant-menu-item-selected) {
  background: var(--color-brand);
}

.desktop-home__topbar {
  display: flex;
  height: 68px;
  align-items: center;
  justify-content: space-between;
  padding: 0 28px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 17px;
  font-weight: 600;
  line-height: normal;
}

.desktop-home__topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.desktop-home__content {
  padding: 28px 32px 40px;
  background: var(--color-canvas);
}

.desktop-home__heading p,
.desktop-home__heading h1 {
  margin: 0;
}

.desktop-home__heading p {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.desktop-home__heading h1 {
  margin-top: 2px;
  font-size: 25px;
  line-height: 1.4;
}

.desktop-home__summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(180px, 1fr));
  gap: 16px;
  max-width: 960px;
  margin-top: 24px;
}

.desktop-home__summary article {
  display: flex;
  min-height: 92px;
  align-items: center;
  justify-content: space-between;
  padding: 20px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.desktop-home__summary article:nth-child(1) {
  border-top: 3px solid var(--color-brand);
}

.desktop-home__summary article:nth-child(2) {
  border-top: 3px solid var(--color-accent);
}

.desktop-home__summary article:nth-child(3) {
  border-top: 3px solid var(--color-danger);
}

.desktop-home__summary span {
  color: var(--color-text-secondary);
}

.desktop-home__summary strong {
  font-size: 24px;
}

.desktop-home__pending {
  max-width: 960px;
  margin-top: 36px;
  padding-top: 24px;
  border-top: 1px solid var(--color-border);
}

.desktop-home__pending h2 {
  margin: 0 0 12px;
  font-size: 18px;
}
</style>
