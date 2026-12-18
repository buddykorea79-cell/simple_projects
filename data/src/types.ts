export interface DataTable {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface SourceItem {
  id: string;
  fileName: string;
  sheetName?: string;
  rawRows: string[][];
  headerRowIndex: number;
  useFirstRowAsHeader: boolean;
  enabled: boolean;
}

export type ColumnType = 'number' | 'date' | 'text';

export interface ColumnProfile {
  index: number;
  name: string;
  type: ColumnType;
  nonEmptyCount: number;
  emptyCount: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  sum?: number;
  mean?: number;
  median?: number;
}

export type MergeMode = 'append' | 'join' | 'sideBySide';
export type AppendColumnScope = 'union' | 'intersection' | 'positional';
export type JoinKind = 'outer' | 'left' | 'inner';

export interface MergeConfig {
  mode: MergeMode;
  appendScope: AppendColumnScope;
  addSourceColumn: boolean;
  sourceColumnName: string;
  joinKind: JoinKind;
  /** SourceItem.id -> key column index */
  joinKeys: Record<string, number>;
}

export type ChartType =
  | 'bar'
  | 'hbar'
  | 'line'
  | 'area'
  | 'pie'
  | 'scatter'
  | 'histogram'
  | 'heatmap';

export type AggMethod = 'sum' | 'avg' | 'count' | 'max' | 'min' | 'raw';

export type PaletteId = 'classic' | 'warm' | 'ocean' | 'vivid' | 'mono';

export interface ChartConfig {
  type: ChartType;
  title: string;
  subtitle: string;
  xCol: number;
  yCols: number[];
  sizeCol: number;
  groupCol: number;
  heatColCol: number;
  heatValCol: number;
  agg: AggMethod;
  sortBy: 'none' | 'desc' | 'asc' | 'label';
  topN: number;
  groupOthers: boolean;
  stacked: boolean;
  donut: boolean;
  bins: number;
  showValues: boolean;
  showGrid: boolean;
  showTrend: boolean;
  darkStage: boolean;
  palette: PaletteId;
}
