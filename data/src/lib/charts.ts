import type {
  AggMethod,
  ChartConfig,
  ColumnProfile,
  DataTable,
  PaletteId,
} from '../types';
import { computeMedian, parseNumericValue, profileColumns } from './parse';

export const PALETTES: Record<PaletteId, { name: string; colors: string[] }> = {
  classic: {
    name: '동키 클래식',
    colors: ['#141a33', '#d9b45f', '#2e7a57', '#c76b4b', '#4d7ea8', '#8b6bb1', '#6e8b3d', '#b85d79'],
  },
  warm: {
    name: '에디토리얼 웜',
    colors: ['#b85042', '#d99b43', '#e0b968', '#6b8e78', '#3c4f65', '#9c6644', '#c97a63', '#526582'],
  },
  ocean: {
    name: '오션 · 포레스트',
    colors: ['#1b4965', '#2e7a57', '#4ba3c3', '#72b5a4', '#26619c', '#3d7a80', '#7ea8be', '#16324f'],
  },
  vivid: {
    name: '비비드 팝',
    colors: ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'],
  },
  mono: {
    name: '모노크롬 잉크',
    colors: ['#141a33', '#2e3859', '#4a5578', '#687399', '#8a94b5', '#a9853f', '#c9aa67', '#dfd0a8'],
  },
};

export function formatExactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n) : Number(n.toFixed(2));
  return rounded.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}

export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, '')}억`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(1).replace(/\.0$/, '')}만`;
  if (abs >= 1000) return Math.round(n).toLocaleString('ko-KR');
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1).replace(/\.0$/, '');
}

export interface CategorySeriesResult {
  categories: string[];
  series: { name: string; values: number[] }[];
}

function aggregateBucket(nums: number[], rowCount: number, agg: AggMethod): number {
  if (agg === 'count') return nums.length > 0 ? nums.length : rowCount;
  if (nums.length === 0) return 0;
  if (agg === 'sum' || agg === 'raw') return nums.reduce((a, b) => a + b, 0);
  if (agg === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (agg === 'max') return Math.max(...nums);
  if (agg === 'min') return Math.min(...nums);
  return 0;
}

export function buildCategorySeries(
  table: DataTable,
  config: ChartConfig,
): CategorySeriesResult {
  if (table.headers.length === 0 || table.rows.length === 0) {
    return { categories: [], series: [] };
  }

  const xCol = Math.max(0, Math.min(config.xCol, table.headers.length - 1));
  const yCols = config.yCols.filter(c => c >= 0 && c < table.headers.length);
  const countOnly = config.agg === 'count' && yCols.length === 0;
  const activeYCols = countOnly ? [-1] : yCols.length > 0 ? yCols : [];

  if (activeYCols.length === 0) {
    return { categories: [], series: [] };
  }

  if (config.agg === 'raw') {
    let entries = table.rows.map((r, rIdx) => {
      const cat = (r[xCol] ?? '').trim() || `행 ${rIdx + 1}`;
      const vals = activeYCols.map(yc => (yc < 0 ? 1 : (parseNumericValue(r[yc] ?? '') ?? 0)));
      return { cat, vals, total: vals.reduce((a, b) => a + b, 0) };
    });

    if (config.sortBy === 'desc') entries.sort((a, b) => b.total - a.total);
    else if (config.sortBy === 'asc') entries.sort((a, b) => a.total - b.total);
    else if (config.sortBy === 'label') {
      entries.sort((a, b) => a.cat.localeCompare(b.cat, 'ko', { numeric: true }));
    }

    if (config.topN > 0 && entries.length > config.topN) {
      const head = entries.slice(0, config.topN);
      if (config.groupOthers) {
        const tail = entries.slice(config.topN);
        const sumVals = activeYCols.map((_, sIdx) =>
          tail.reduce((acc, item) => acc + item.vals[sIdx], 0),
        );
        head.push({
          cat: '기타',
          vals: sumVals,
          total: sumVals.reduce((a, b) => a + b, 0),
        });
      }
      entries = head;
    }

    return {
      categories: entries.map(e => e.cat),
      series: activeYCols.map((yc, sIdx) => ({
        name: yc < 0 ? '건수' : table.headers[yc],
        values: entries.map(e => e.vals[sIdx]),
      })),
    };
  }

  interface GroupBucket {
    cat: string;
    rowCount: number;
    numsBySeries: number[][];
  }

  const order: string[] = [];
  const buckets = new Map<string, GroupBucket>();

  for (const r of table.rows) {
    const cat = (r[xCol] ?? '').trim() || '(빈 값)';
    let bucket = buckets.get(cat);
    if (!bucket) {
      bucket = {
        cat,
        rowCount: 0,
        numsBySeries: activeYCols.map(() => []),
      };
      buckets.set(cat, bucket);
      order.push(cat);
    }
    bucket.rowCount += 1;
    activeYCols.forEach((yc, sIdx) => {
      if (yc < 0) return;
      const n = parseNumericValue(r[yc] ?? '');
      if (n !== null) bucket!.numsBySeries[sIdx].push(n);
    });
  }

  let entries = order.map(cat => {
    const b = buckets.get(cat)!;
    const vals = activeYCols.map((_, sIdx) =>
      aggregateBucket(b.numsBySeries[sIdx], b.rowCount, config.agg),
    );
    return {
      cat,
      bucket: b,
      vals,
      total: vals.reduce((a, c) => a + c, 0),
    };
  });

  if (config.sortBy === 'desc') entries.sort((a, b) => b.total - a.total);
  else if (config.sortBy === 'asc') entries.sort((a, b) => a.total - b.total);
  else if (config.sortBy === 'label') {
    entries.sort((a, b) => a.cat.localeCompare(b.cat, 'ko', { numeric: true }));
  }

  if (config.topN > 0 && entries.length > config.topN) {
    const head = entries.slice(0, config.topN);
    if (config.groupOthers) {
      const tail = entries.slice(config.topN);
      const otherRowCount = tail.reduce((acc, it) => acc + it.bucket.rowCount, 0);
      const otherVals = activeYCols.map((_, sIdx) => {
        const mergedNums = tail.flatMap(it => it.bucket.numsBySeries[sIdx]);
        return aggregateBucket(mergedNums, otherRowCount, config.agg);
      });
      head.push({
        cat: '기타',
        bucket: { cat: '기타', rowCount: otherRowCount, numsBySeries: [] },
        vals: otherVals,
        total: otherVals.reduce((a, c) => a + c, 0),
      });
    }
    entries = head;
  }

  return {
    categories: entries.map(e => e.cat),
    series: activeYCols.map((yc, sIdx) => ({
      name: yc < 0 ? '건수' : table.headers[yc],
      values: entries.map(e => e.vals[sIdx]),
    })),
  };
}

export interface ScatterPoint {
  x: number;
  y: number;
  size: number;
  group: string;
  label: string;
}

export interface ScatterResult {
  points: ScatterPoint[];
  regression: { slope: number; intercept: number; r: number; r2: number } | null;
}

export function buildScatterData(table: DataTable, config: ChartConfig): ScatterResult {
  if (table.headers.length === 0) return { points: [], regression: null };

  const xCol = Math.max(0, Math.min(config.xCol, table.headers.length - 1));
  const yCol =
    config.yCols[0] !== undefined && config.yCols[0] >= 0 && config.yCols[0] < table.headers.length
      ? config.yCols[0]
      : xCol;

  const sizeCol =
    config.sizeCol >= 0 && config.sizeCol < table.headers.length ? config.sizeCol : -1;
  const groupCol =
    config.groupCol >= 0 && config.groupCol < table.headers.length ? config.groupCol : -1;

  // 툴팁용 라벨 컬럼 (groupCol이 있으면 우선, 없으면 x/y가 아닌 첫 컬럼)
  const labelCol =
    groupCol >= 0
      ? groupCol
      : table.headers.findIndex((_, i) => i !== xCol && i !== yCol);

  const points: ScatterPoint[] = [];
  for (let i = 0; i < table.rows.length; i++) {
    const r = table.rows[i];
    const x = parseNumericValue(r[xCol] ?? '');
    const y = parseNumericValue(r[yCol] ?? '');
    if (x === null || y === null) continue;
    const sizeRaw = sizeCol >= 0 ? parseNumericValue(r[sizeCol] ?? '') : null;
    const size = sizeRaw !== null && sizeRaw > 0 ? sizeRaw : 1;
    const group = groupCol >= 0 ? (r[groupCol] ?? '').trim() || '(빈 값)' : '전체';
    const label = labelCol >= 0 ? (r[labelCol] ?? '').trim() || `행 ${i + 1}` : `행 ${i + 1}`;
    points.push({ x, y, size, group, label });
  }

  let regression: ScatterResult['regression'] = null;
  if (points.length >= 2) {
    const n = points.length;
    const meanX = points.reduce((s, p) => s + p.x, 0) / n;
    const meanY = points.reduce((s, p) => s + p.y, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (const p of points) {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    if (denX > 0) {
      const slope = num / denX;
      const intercept = meanY - slope * meanX;
      const r = denY > 0 ? num / Math.sqrt(denX * denY) : 0;
      regression = { slope, intercept, r, r2: r * r };
    }
  }

  return { points, regression };
}

export interface HistogramBin {
  label: string;
  x0: number;
  x1: number;
  count: number;
}

export interface HistogramResult {
  bins: HistogramBin[];
  min: number;
  max: number;
  mean: number;
  median: number;
  total: number;
}

export function buildHistogramData(
  table: DataTable,
  colIdx: number,
  binCount = 10,
): HistogramResult {
  if (colIdx < 0 || colIdx >= table.headers.length) {
    return { bins: [], min: 0, max: 0, mean: 0, median: 0, total: 0 };
  }
  const nums = table.rows
    .map(r => parseNumericValue(r[colIdx] ?? ''))
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);

  if (nums.length === 0) {
    return { bins: [], min: 0, max: 0, mean: 0, median: 0, total: 0 };
  }

  const min = nums[0];
  const max = nums[nums.length - 1];
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const median = computeMedian(nums);

  if (min === max) {
    return {
      bins: [{ label: formatCompactNumber(min), x0: min, x1: max, count: nums.length }],
      min,
      max,
      mean,
      median,
      total: nums.length,
    };
  }

  const count = Math.max(3, Math.min(40, Math.round(binCount)));
  const width = (max - min) / count;
  const bins: HistogramBin[] = Array.from({ length: count }, (_, i) => {
    const x0 = min + i * width;
    const x1 = i === count - 1 ? max : min + (i + 1) * width;
    return {
      label: `${formatCompactNumber(x0)}~${formatCompactNumber(x1)}`,
      x0,
      x1,
      count: 0,
    };
  });

  for (const n of nums) {
    let idx = Math.floor((n - min) / width);
    if (idx >= count) idx = count - 1;
    if (idx < 0) idx = 0;
    bins[idx].count += 1;
  }

  return { bins, min, max, mean, median, total: nums.length };
}

export interface HeatmapResult {
  rowLabels: string[];
  colLabels: string[];
  matrix: (number | null)[][];
  min: number;
  max: number;
}

export function buildHeatmapData(
  table: DataTable,
  rowColIdx: number,
  colColIdx: number,
  valColIdx: number,
  agg: AggMethod,
): HeatmapResult {
  if (
    rowColIdx < 0 ||
    rowColIdx >= table.headers.length ||
    colColIdx < 0 ||
    colColIdx >= table.headers.length
  ) {
    return { rowLabels: [], colLabels: [], matrix: [], min: 0, max: 0 };
  }

  const rowFreq = new Map<string, number>();
  const colFreq = new Map<string, number>();
  const cellNums = new Map<string, number[]>();
  const cellCounts = new Map<string, number>();

  for (const r of table.rows) {
    const rk = (r[rowColIdx] ?? '').trim() || '(빈 값)';
    const ck = (r[colColIdx] ?? '').trim() || '(빈 값)';
    rowFreq.set(rk, (rowFreq.get(rk) ?? 0) + 1);
    colFreq.set(ck, (colFreq.get(ck) ?? 0) + 1);
    const key = `${rk}\u0001${ck}`;
    cellCounts.set(key, (cellCounts.get(key) ?? 0) + 1);
    if (valColIdx >= 0 && valColIdx < table.headers.length) {
      const n = parseNumericValue(r[valColIdx] ?? '');
      if (n !== null) {
        const list = cellNums.get(key);
        if (list) list.push(n);
        else cellNums.set(key, [n]);
      }
    }
  }

  const rowLabels = [...rowFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 18)
    .map(e => e[0]);
  const colLabels = [...colFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 18)
    .map(e => e[0]);

  let min = Infinity;
  let max = -Infinity;

  const matrix = rowLabels.map(rk =>
    colLabels.map(ck => {
      const key = `${rk}\u0001${ck}`;
      const rowCount = cellCounts.get(key) ?? 0;
      if (rowCount === 0) return null;
      const nums = cellNums.get(key) ?? [];
      if (agg !== 'count' && valColIdx >= 0 && nums.length === 0) return null;
      const val = aggregateBucket(nums, rowCount, agg);
      if (val < min) min = val;
      if (val > max) max = val;
      return val;
    }),
  );

  if (!Number.isFinite(min)) min = 0;
  if (!Number.isFinite(max)) max = 0;

  return { rowLabels, colLabels, matrix, min, max };
}

/** 현재 차트에 집계된 결과를 CSV/편집용 DataTable로 변환해 저장할 수 있게 한다. */
export function buildChartSummaryTable(table: DataTable, config: ChartConfig): DataTable {
  const title = `${config.title || table.title}_집계`;
  if (config.type === 'histogram') {
    const colIdx = config.yCols[0] ?? config.xCol;
    const res = buildHistogramData(table, colIdx, config.bins);
    return {
      title,
      headers: ['구간', '시작값', '끝값', '건수'],
      rows: res.bins.map(b => [b.label, String(b.x0), String(b.x1), String(b.count)]),
    };
  }
  if (config.type === 'scatter') {
    const res = buildScatterData(table, config);
    const xName = table.headers[config.xCol] ?? 'X';
    const yName = table.headers[config.yCols[0] ?? config.xCol] ?? 'Y';
    return {
      title,
      headers: ['라벨', '그룹', xName, yName, '크기'],
      rows: res.points.map(p => [p.label, p.group, String(p.x), String(p.y), String(p.size)]),
    };
  }
  if (config.type === 'heatmap') {
    const res = buildHeatmapData(table, config.xCol, config.heatColCol, config.heatValCol, config.agg);
    return {
      title,
      headers: [table.headers[config.xCol] ?? '행', ...res.colLabels],
      rows: res.rowLabels.map((rk, rIdx) => [
        rk,
        ...res.matrix[rIdx].map(v => (v === null ? '' : String(v))),
      ]),
    };
  }

  const res = buildCategorySeries(table, config);
  return {
    title,
    headers: [table.headers[config.xCol] ?? '항목', ...res.series.map(s => s.name)],
    rows: res.categories.map((cat, idx) => [
      cat,
      ...res.series.map(s => String(s.values[idx] ?? 0)),
    ]),
  };
}

/** 테이블의 컬럼 타입을 분석해 바로 의미 있는 첫 차트 구성을 자동으로 추천한다. */
export function autoSuggestChartConfig(
  table: DataTable,
  prev?: Partial<ChartConfig>,
): ChartConfig {
  const profiles: ColumnProfile[] = profileColumns(table);
  const numCols = profiles.filter(p => p.type === 'number');
  const catCols = profiles.filter(p => p.type !== 'number');

  const xCol = catCols[0]?.index ?? 0;
  const secondCatCol = catCols[1]?.index ?? catCols[0]?.index ?? 0;
  const yCols = numCols.length > 0 ? numCols.slice(0, 2).map(c => c.index) : [];

  return {
    type: prev?.type ?? 'bar',
    title: table.title || '데이터 시각화',
    subtitle: `${table.rows.length.toLocaleString()}행 · ${table.headers.length}개 컬럼`,
    xCol,
    yCols,
    sizeCol: numCols[2]?.index ?? -1,
    groupCol: catCols[0]?.index ?? -1,
    heatColCol: secondCatCol,
    heatValCol: numCols[0]?.index ?? -1,
    agg: numCols.length > 0 ? 'sum' : 'count',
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
    palette: prev?.palette ?? 'classic',
  };
}
