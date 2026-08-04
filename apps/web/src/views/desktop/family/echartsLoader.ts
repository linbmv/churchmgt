interface EChartsEventParameters {
  dataType?: string;
  data?: unknown;
}

export interface EChartsInstance {
  setOption(option: unknown, options?: { notMerge?: boolean }): void;
  resize(): void;
  dispose(): void;
  on(event: 'dblclick', handler: (params: EChartsEventParameters) => void): void;
  off(event: 'dblclick', handler: (params: EChartsEventParameters) => void): void;
}

interface EChartsExtensionModule {
  install(registers: unknown): void;
}

export interface EChartsCoreModule {
  init(
    element: HTMLElement,
    theme?: string | null,
    options?: { renderer?: 'canvas'; devicePixelRatio?: number },
  ): EChartsInstance;
  use(extensions: EChartsExtensionModule[]): void;
}

const ECHARTS_VERSION = '6.1.0';
const ECHARTS_BASE_URL = `https://esm.sh/echarts@${ECHARTS_VERSION}`;
const moduleUrls = {
  core: `${ECHARTS_BASE_URL}/core?target=es2020`,
  graph: `${ECHARTS_BASE_URL}/lib/chart/graph/install?target=es2020`,
  tooltip: `${ECHARTS_BASE_URL}/lib/component/tooltip/install?target=es2020`,
  canvas: `${ECHARTS_BASE_URL}/lib/renderer/installCanvasRenderer?target=es2020`,
} as const;

let loader: Promise<EChartsCoreModule> | null = null;

async function importModule<T>(url: string): Promise<T> {
  return import(/* @vite-ignore */ url) as Promise<T>;
}

export function loadECharts(): Promise<EChartsCoreModule> {
  loader ??= Promise.all([
    importModule<EChartsCoreModule>(moduleUrls.core),
    importModule<EChartsExtensionModule>(moduleUrls.graph),
    importModule<EChartsExtensionModule>(moduleUrls.tooltip),
    importModule<EChartsExtensionModule>(moduleUrls.canvas),
  ])
    .then(([core, graph, tooltip, canvas]) => {
      core.use([graph, tooltip, canvas]);
      return core;
    })
    .catch((error: unknown) => {
      loader = null;
      throw error;
    });

  return loader;
}
