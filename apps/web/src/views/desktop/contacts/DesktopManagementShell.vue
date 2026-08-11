<script setup lang="ts">
import {
  BarChartOutlined,
  CalendarOutlined,
  ContactsOutlined,
  HeartOutlined,
  HomeOutlined,
  LogoutOutlined,
  ProjectOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  SettingOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons-vue';
import {
  Button as AButton,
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
import { useAuthStore } from '@/stores/auth';
import ReminderBell from '@/views/mobile/notify/ReminderBell.vue';

defineProps<{
  selected:
    | 'contacts'
    | 'groups'
    | 'meetings'
    | 'visits'
    | 'resources'
    | 'reports'
    | 'system'
    | 'schedules'
    | 'prayer'
    | 'followup'
    | 'settings';
  title: string;
}>();

const router = useRouter();
const { logout } = useAuth();
const authStore = useAuthStore();
const canManageSystem = computed(() =>
  Boolean(authStore.user?.roles.some((role) => role === 'super_admin' || role === 'admin')),
);
const canAccessWorkerTools = computed(() =>
  Boolean(
    authStore.user?.roles.some((role) =>
      ['super_admin', 'admin', 'group_leader'].includes(role),
    ),
  ),
);

function handleMenuClick(info: { key: string | number }): void {
  const routeNames: Record<string, string> = {
    home: 'desktop-home',
    contacts: 'desktop-contacts',
    groups: 'desktop-groups',
    meetings: 'desktop-meetings',
    schedules: 'desktop-schedules',
    visits: 'desktop-visits',
    prayer: 'desktop-prayer',
    followup: 'desktop-followup',
    resources: 'desktop-resources',
    reports: 'desktop-stats',
    system: 'desktop-system-trash',
    settings: 'desktop-settings',
  };
  const routeName = routeNames[String(info.key)];
  if (routeName) {
    void router.push({ name: routeName });
  }
}
</script>

<template>
  <a-layout class="management-shell">
    <a-layout-sider class="management-shell__sider" :width="220" :trigger="null">
      <div class="management-shell__brand">
        <img src="/favicon.svg" alt="" width="36" height="36" />
        <span>泛亚聚会管理</span>
      </div>

      <a-menu theme="dark" mode="inline" :selected-keys="[selected]" @click="handleMenuClick">
        <a-menu-item key="home">
          <home-outlined />
          <span>首页</span>
        </a-menu-item>
        <a-menu-item key="contacts">
          <contacts-outlined />
          <span>联系人管理</span>
        </a-menu-item>
        <a-menu-item key="groups">
          <team-outlined />
          <span>分组管理</span>
        </a-menu-item>
        <a-menu-item key="meetings">
          <calendar-outlined />
          <span>聚会管理</span>
        </a-menu-item>
        <a-menu-item v-if="canAccessWorkerTools" key="schedules">
          <schedule-outlined />
          <span>事奉排班</span>
        </a-menu-item>
        <a-menu-item key="visits">
          <usergroup-add-outlined />
          <span>探访管理</span>
        </a-menu-item>
        <a-menu-item v-if="canAccessWorkerTools" key="prayer">
          <heart-outlined />
          <span>祷告管理</span>
        </a-menu-item>
        <a-menu-item v-if="canAccessWorkerTools" key="followup">
          <project-outlined />
          <span>新人跟进</span>
        </a-menu-item>
        <a-menu-item key="resources">
          <read-outlined />
          <span>资源库</span>
        </a-menu-item>
        <a-menu-item key="reports">
          <bar-chart-outlined />
          <span>统计报表</span>
        </a-menu-item>
        <a-menu-item v-if="canManageSystem" key="system">
          <setting-outlined />
          <span>系统管理</span>
        </a-menu-item>
        <a-menu-item key="settings">
          <safety-certificate-outlined />
          <span>账号安全</span>
        </a-menu-item>
      </a-menu>
    </a-layout-sider>

    <a-layout class="management-shell__main">
      <a-layout-header class="management-shell__topbar">
        <strong>{{ title }}</strong>
        <div class="management-shell__topbar-actions">
          <slot name="topbar-actions" />
          <reminder-bell />
          <a-tooltip title="退出登录">
            <a-button type="text" shape="circle" aria-label="退出登录" @click="logout">
              <template #icon><logout-outlined /></template>
            </a-button>
          </a-tooltip>
        </div>
      </a-layout-header>

      <a-layout-content class="management-shell__content">
        <slot />
      </a-layout-content>
    </a-layout>
  </a-layout>
</template>

<style scoped>
.management-shell {
  min-height: 100vh;
}

.management-shell__sider {
  background: #153a32;
}

.management-shell__brand {
  display: flex;
  height: 64px;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid rgb(255 255 255 / 12%);
  color: #ffffff;
  font-size: 16px;
  font-weight: 700;
  white-space: nowrap;
}

.management-shell__brand img {
  flex: none;
  border-radius: 6px;
}

.management-shell__sider :deep(.ant-menu-dark) {
  padding: 10px 8px;
  background: #153a32;
}

.management-shell__sider :deep(.ant-menu-item) {
  min-height: 42px;
  margin: 3px 0;
  border-radius: 6px;
  line-height: 42px;
}

.management-shell__sider :deep(.ant-menu-item-selected) {
  background: var(--color-brand);
}

.management-shell__main {
  min-width: 0;
}

.management-shell__topbar {
  display: flex;
  height: 64px;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 17px;
  line-height: normal;
}

.management-shell__topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.management-shell__content {
  min-width: 0;
  padding: 20px 24px 28px;
  background: var(--color-canvas);
}
</style>
