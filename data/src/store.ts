import { create } from 'zustand';
import type { ChartConfig, DataTable, MergeConfig, SourceItem } from './types';
import { autoSuggestChartConfig } from './lib/charts';
import { suggestJoinKeys } from './lib/merge';

export type WorkspaceStep = 'import' | 'edit' | 'visualize';

const DEFAULT_MERGE: MergeConfig = {
  mode: 'append',
  appendScope: 'union',
  addSourceColumn: true,
  sourceColumnName: '출처파일',
  joinKind: 'left',
  joinKeys: {},
};

const EMPTY_CHART: ChartConfig = {
  type: 'bar',
  title: '데이터 시각화',
  subtitle: '',
  xCol: 0,
  yCols: [],
  sizeCol: -1,
  groupCol: -1,
  heatColCol: 0,
  heatValCol: -1,
  agg: 'sum',
  sortBy: 'desc',
  topN: 15,
  groupOthers: true,
  stacked: false,
  donut: true,
  bins: 10,
  showValues: true,
  showGrid: true,
  showTrend: true,
  darkStage: false,
  palette: 'classic',
};

function syncChartWithTable(
  prevChart: ChartConfig,
  oldTable: DataTable | null,
  nextTable: DataTable,
): ChartConfig {
  const colCount = nextTable.headers.length;
  if (colCount === 0) return prevChart;

  const validY = prevChart.yCols.filter(c => c >= 0 && c < colCount);
  const outOfRange =
    prevChart.xCol < 0 ||
    prevChart.xCol >= colCount ||
    (prevChart.yCols.length > 0 && validY.length === 0);

  if (outOfRange) {
    return autoSuggestChartConfig(nextTable, {
      type: prevChart.type,
      palette: prevChart.palette,
      darkStage: prevChart.darkStage,
    });
  }

  const titleSynced =
    oldTable && prevChart.title === oldTable.title ? nextTable.title : prevChart.title;

  return {
    ...prevChart,
    title: titleSynced,
    subtitle: `${nextTable.rows.length.toLocaleString()}행 · ${colCount}개 컬럼`,
    yCols: validY,
    sizeCol: prevChart.sizeCol < colCount ? prevChart.sizeCol : -1,
    groupCol: prevChart.groupCol < colCount ? prevChart.groupCol : -1,
    heatColCol: prevChart.heatColCol < colCount ? prevChart.heatColCol : 0,
    heatValCol: prevChart.heatValCol < colCount ? prevChart.heatValCol : -1,
  };
}

interface DataWorkshopState {
  step: WorkspaceStep;
  sources: SourceItem[];
  mergeConfig: MergeConfig;
  table: DataTable | null;
  baseMergedTable: DataTable | null;
  past: DataTable[];
  future: DataTable[];
  chartConfig: ChartConfig;

  setStep: (step: WorkspaceStep) => void;
  addSources: (items: SourceItem[], replace?: boolean, mergeHint?: Partial<MergeConfig>) => void;
  updateSource: (id: string, patch: Partial<SourceItem>) => void;
  removeSource: (id: string) => void;
  moveSource: (id: string, dir: -1 | 1) => void;
  clearSources: () => void;
  setMergeConfig: (patch: Partial<MergeConfig>) => void;
  applyMergeAndEdit: (merged: DataTable, nextStep?: WorkspaceStep) => void;
  applyTableTransform: (nextTable: DataTable) => void;
  undo: () => void;
  redo: () => void;
  resetToMerged: () => void;
  setChartConfig: (patch: Partial<ChartConfig>) => void;
  resetChartAuto: () => void;
}

export const useDataStore = create<DataWorkshopState>((set, get) => ({
  step: 'import',
  sources: [],
  mergeConfig: DEFAULT_MERGE,
  table: null,
  baseMergedTable: null,
  past: [],
  future: [],
  chartConfig: EMPTY_CHART,

  setStep: step => set({ step }),

  addSources: (items, replace = false, mergeHint) =>
    set(s => {
      const nextSources = replace ? items : [...s.sources, ...items];
      const suggestedKeys = suggestJoinKeys(nextSources);
      return {
        sources: nextSources,
        mergeConfig: {
          ...s.mergeConfig,
          ...mergeHint,
          joinKeys: {
            ...suggestedKeys,
            ...(replace ? {} : s.mergeConfig.joinKeys),
            ...(mergeHint?.joinKeys ?? {}),
          },
        },
      };
    }),

  updateSource: (id, patch) =>
    set(s => {
      const nextSources = s.sources.map(item => (item.id === id ? { ...item, ...patch } : item));
      const suggestedKeys = suggestJoinKeys(nextSources);
      return {
        sources: nextSources,
        mergeConfig: {
          ...s.mergeConfig,
          joinKeys: { ...suggestedKeys, ...s.mergeConfig.joinKeys },
        },
      };
    }),

  removeSource: id =>
    set(s => ({
      sources: s.sources.filter(item => item.id !== id),
    })),

  moveSource: (id, dir) =>
    set(s => {
      const idx = s.sources.findIndex(item => item.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= s.sources.length) return s;
      const next = [...s.sources];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { sources: next };
    }),

  clearSources: () =>
    set({
      sources: [],
      mergeConfig: DEFAULT_MERGE,
    }),

  setMergeConfig: patch =>
    set(s => ({
      mergeConfig: { ...s.mergeConfig, ...patch },
    })),

  applyMergeAndEdit: (merged, nextStep = 'edit') => {
    const prevPalette = get().chartConfig.palette;
    set({
      table: merged,
      baseMergedTable: merged,
      past: [],
      future: [],
      chartConfig: autoSuggestChartConfig(merged, { palette: prevPalette }),
      step: nextStep,
    });
  },

  applyTableTransform: nextTable =>
    set(s => {
      const oldTable = s.table;
      const nextPast = oldTable ? [...s.past.slice(-29), oldTable] : s.past;
      return {
        table: nextTable,
        past: nextPast,
        future: [],
        chartConfig: syncChartWithTable(s.chartConfig, oldTable, nextTable),
      };
    }),

  undo: () =>
    set(s => {
      if (s.past.length === 0 || !s.table) return s;
      const previous = s.past[s.past.length - 1];
      return {
        table: previous,
        past: s.past.slice(0, -1),
        future: [s.table, ...s.future.slice(0, 29)],
        chartConfig: syncChartWithTable(s.chartConfig, s.table, previous),
      };
    }),

  redo: () =>
    set(s => {
      if (s.future.length === 0 || !s.table) return s;
      const next = s.future[0];
      return {
        table: next,
        past: [...s.past.slice(-29), s.table],
        future: s.future.slice(1),
        chartConfig: syncChartWithTable(s.chartConfig, s.table, next),
      };
    }),

  resetToMerged: () =>
    set(s => {
      if (!s.baseMergedTable) return s;
      const nextPast = s.table ? [...s.past.slice(-29), s.table] : s.past;
      return {
        table: s.baseMergedTable,
        past: nextPast,
        future: [],
        chartConfig: autoSuggestChartConfig(s.baseMergedTable, {
          palette: s.chartConfig.palette,
          type: s.chartConfig.type,
        }),
      };
    }),

  setChartConfig: patch =>
    set(s => ({
      chartConfig: { ...s.chartConfig, ...patch },
    })),

  resetChartAuto: () =>
    set(s => {
      if (!s.table) return s;
      return {
        chartConfig: autoSuggestChartConfig(s.table, {
          type: s.chartConfig.type,
          palette: s.chartConfig.palette,
        }),
      };
    }),
}));
