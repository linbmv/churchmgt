<script setup lang="ts">
import type { FamilyGraphDto, FamilyGraphNodeDto } from '@pacams/shared';
import { RelationshipType } from '@pacams/shared';
import { Button as AButton, Empty as AEmpty, Spin as ASpin } from 'ant-design-vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { loadECharts, type EChartsInstance } from './echartsLoader';
import { getFamilyGraphStatus } from './familyGraphStatus';

interface GraphChartNode {
  id: string;
  name: string;
  value: string;
  statusLabel: string;
  symbolSize: number;
  itemStyle: {
    color: string;
    borderColor: string;
    borderWidth: number;
    shadowBlur: number;
    shadowColor: string;
  };
  label: {
    color: string;
    fontSize: number;
    fontWeight: number;
  };
}

const props = defineProps<{
  graph: FamilyGraphDto;
  focusPersonId: string;
}>();

const emit = defineEmits<{
  nodeDblclick: [node: FamilyGraphNodeDto];
}>();

const container = ref<HTMLElement>();
const initialising = ref(false);
const loadFailed = ref(false);
const hasNodes = computed(() => props.graph.nodes.length > 0);
let chart: EChartsInstance | null = null;
let resizeObserver: ResizeObserver | null = null;
let removeResizeFallback: (() => void) | null = null;

function relationshipLabel(type: string): string {
  if (type === RelationshipType.Spouse) return '配偶';
  if (type === RelationshipType.Parent) return '亲子';
  return '兄弟姊妹';
}

function graphOption(): unknown {
  const nodes: GraphChartNode[] = props.graph.nodes.map((node) => {
    const status = getFamilyGraphStatus(node.status);
    const focused = node.id === props.focusPersonId;
    return {
      id: node.id,
      name: node.displayName,
      value: status.label,
      statusLabel: status.label,
      symbolSize: focused ? 84 : 70,
      itemStyle: {
        color: status.color,
        borderColor: focused ? '#1f2937' : status.borderColor,
        borderWidth: focused ? 4 : 2,
        shadowBlur: focused ? 14 : 5,
        shadowColor: 'rgba(31, 41, 55, 0.22)',
      },
      label: {
        color: '#ffffff',
        fontSize: focused ? 17 : 15,
        fontWeight: focused ? 700 : 600,
      },
    };
  });
  const edges = props.graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    value: relationshipLabel(edge.type),
    symbol: edge.type === RelationshipType.Parent ? ['none', 'arrow'] : ['none', 'none'],
    lineStyle: {
      color:
        edge.type === RelationshipType.Spouse
          ? '#9a5572'
          : edge.type === RelationshipType.Parent
            ? '#4f6f9f'
            : '#737b87',
      type: edge.type === RelationshipType.Sibling ? 'dashed' : 'solid',
      width: edge.type === RelationshipType.Spouse ? 3 : 2,
      curveness: edge.type === RelationshipType.Spouse ? 0.08 : 0,
    },
  }));

  return {
    animationDuration: 500,
    animationDurationUpdate: 350,
    tooltip: {
      trigger: 'item',
      renderMode: 'richText',
      formatter: (params: { dataType?: string; data?: GraphChartNode; value?: string }) => {
        if (params.dataType === 'node' && params.data) {
          return `${params.data.name}\n聚会状态：${params.data.statusLabel}`;
        }
        return `关系：${String(params.value ?? '')}`;
      },
    },
    series: [
      {
        type: 'graph',
        layout: 'force',
        data: nodes,
        links: edges,
        roam: true,
        draggable: true,
        edgeSymbolSize: [0, 10],
        label: {
          show: true,
          position: 'inside',
          overflow: 'truncate',
          width: 66,
        },
        edgeLabel: {
          show: true,
          formatter: (params: { value?: string }) => String(params.value ?? ''),
          color: '#344054',
          fontSize: 12,
          backgroundColor: '#ffffff',
          padding: [2, 4],
          borderRadius: 3,
        },
        force: {
          repulsion: Math.max(420, Math.min(900, nodes.length * 85)),
          edgeLength: [120, 190],
          gravity: 0.08,
        },
        emphasis: {
          focus: 'adjacency',
          lineStyle: { width: 4 },
        },
      },
    ],
  };
}

function renderGraph(): void {
  if (!chart || !hasNodes.value) return;
  chart.setOption(graphOption(), { notMerge: true });
}

function handleDoubleClick(params: { dataType?: string; data?: unknown }): void {
  if (params.dataType !== 'node' || !params.data || typeof params.data !== 'object') return;
  const nodeId = String((params.data as { id?: unknown }).id ?? '');
  const node = props.graph.nodes.find(({ id }) => id === nodeId);
  if (node) emit('nodeDblclick', node);
}

async function initialiseChart(): Promise<void> {
  if (!container.value || !hasNodes.value || chart || initialising.value) return;

  initialising.value = true;
  loadFailed.value = false;
  try {
    const echarts = await loadECharts();
    await nextTick();
    if (!container.value) return;

    chart = echarts.init(container.value, null, {
      renderer: 'canvas',
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    });
    chart.on('dblclick', handleDoubleClick);
    renderGraph();
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => chart?.resize());
      resizeObserver.observe(container.value);
    } else {
      const resize = (): void => chart?.resize();
      window.addEventListener('resize', resize, { passive: true });
      removeResizeFallback = () => window.removeEventListener('resize', resize);
    }
  } catch {
    loadFailed.value = true;
  } finally {
    initialising.value = false;
  }
}

function retry(): void {
  loadFailed.value = false;
  void initialiseChart();
}

watch(
  () => [props.graph, props.focusPersonId] as const,
  () => {
    if (chart) renderGraph();
    else void initialiseChart();
  },
  { deep: true },
);

onMounted(() => {
  void initialiseChart();
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  removeResizeFallback?.();
  removeResizeFallback = null;
  chart?.off('dblclick', handleDoubleClick);
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div class="family-graph-chart">
    <div ref="container" class="family-graph-chart__canvas" aria-label="家庭关系图" />
    <div v-if="initialising" class="family-graph-chart__state">
      <a-spin size="large" tip="正在加载关系图" />
    </div>
    <div v-else-if="loadFailed" class="family-graph-chart__state">
      <a-empty description="关系图组件加载失败">
        <a-button type="primary" @click="retry">重新加载</a-button>
      </a-empty>
    </div>
  </div>
</template>

<style scoped>
.family-graph-chart {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 540px;
  background: #ffffff;
}

.family-graph-chart__canvas {
  width: 100%;
  height: 100%;
  min-height: 540px;
}

.family-graph-chart__state {
  position: absolute;
  inset: 0;
  display: grid;
  background: rgb(255 255 255 / 92%);
  place-items: center;
}
</style>
