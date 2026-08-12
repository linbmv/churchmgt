<script setup lang="ts">
import { CloudDownloadOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Card as ACard,
  Table as ATable,
  Tag as ATag,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { onMounted, ref } from 'vue';

import { ApiError } from '@/api/client';
import { notifyError, notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import SystemNav from './SystemNav.vue';
import { backupApi, type BackupArchive } from './systemApi';

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const archives = ref<BackupArchive[]>([]);
const archiveDirAvailable = ref(true);
const loading = ref(false);
const downloading = ref(false);

const columns: TableColumnType<BackupArchive>[] = [
  { title: '文件名', dataIndex: 'name', key: 'name', minWidth: 300 },
  { title: '类型', key: 'kind', width: 100 },
  { title: '大小', key: 'size', width: 120 },
  { title: '备份时间', key: 'modifiedAt', width: 190 },
];

function archiveRecord(record: Record<string, unknown>): BackupArchive {
  return record as unknown as BackupArchive;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function loadStatus(): Promise<void> {
  loading.value = true;
  try {
    const status = await backupApi.status();
    archives.value = status.archives;
    archiveDirAvailable.value = status.archiveDirAvailable;
  } finally {
    loading.value = false;
  }
}

async function handleDownload(): Promise<void> {
  downloading.value = true;
  try {
    await backupApi.download();
    notifySuccess('备份已开始下载，请妥善保存到安全位置');
  } catch (error) {
    notifyError(error instanceof ApiError ? error.message : '备份下载失败，请稍后重试');
  } finally {
    downloading.value = false;
  }
}

onMounted(() => {
  void loadStatus();
});
</script>

<template>
  <desktop-management-shell selected="system" title="系统管理">
    <div class="backup-view">
      <system-nav active="backup" />

      <a-card title="下载全量备份" class="backup-view__card">
        <p class="backup-view__hint">
          点击按钮会即时导出当前数据库的完整备份（.sql.gz，未加密），请下载后保存到安全位置 （如加密
          U 盘）。备份包含全部会众个人资料，切勿通过聊天工具随意转发。
        </p>
        <a-button type="primary" size="large" :loading="downloading" @click="handleDownload">
          <template #icon><cloud-download-outlined /></template>
          下载全量备份
        </a-button>
      </a-card>

      <a-card class="backup-view__card">
        <template #title>
          服务器定时备份
          <a-button type="text" size="small" :loading="loading" @click="loadStatus">
            <template #icon><reload-outlined /></template>
          </a-button>
        </template>

        <a-alert
          v-if="!archiveDirAvailable"
          type="warning"
          show-icon
          message="未检测到定时备份目录"
          description="仅在 Docker 部署且挂载了 backups 目录时可见；开发环境出现此提示属正常。"
          class="backup-view__alert"
        />

        <p class="backup-view__hint">
          以下是备份服务自动生成的加密备份（保留最近 30 天 + 12 个月），存放在服务器 backups/
          目录。恢复方法见《恢复演练手册》，解密需要部署时设置的备份口令。
        </p>

        <a-table
          :columns="columns"
          :data-source="archives"
          :loading="loading"
          row-key="name"
          :pagination="{ pageSize: 10, hideOnSinglePage: true }"
          size="middle"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'kind'">
              <a-tag :color="archiveRecord(record).kind === 'monthly' ? 'blue' : 'default'">
                {{ archiveRecord(record).kind === 'monthly' ? '月备' : '日备' }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'size'">
              {{ formatSize(archiveRecord(record).sizeBytes) }}
            </template>
            <template v-else-if="column.key === 'modifiedAt'">
              {{ dateTimeFormatter.format(new Date(archiveRecord(record).modifiedAt)) }}
            </template>
          </template>
        </a-table>
      </a-card>
    </div>
  </desktop-management-shell>
</template>

<style scoped>
.backup-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.backup-view__card :deep(.ant-card-head-title) {
  display: flex;
  align-items: center;
  gap: 8px;
}

.backup-view__hint {
  margin-bottom: 16px;
  color: rgba(0, 0, 0, 0.65);
  max-width: 720px;
}

.backup-view__alert {
  margin-bottom: 16px;
}
</style>
