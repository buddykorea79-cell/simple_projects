import { forwardRef, useMemo, useState } from 'react';
import type { ChartConfig, DataTable } from '../types';
import {
  PALETTES,
  buildCategorySeries,
  buildHeatmapData,
  buildHistogramData,
  buildScatterData,
  formatCompactNumber,
  formatExactNumber,
} from '../lib/charts';

const SVG_W = 920;
const SVG_H = 520;
const FONT_SANS = "'Noto Sans KR', 'Malgun Gothic', sans-serif";
const FONT_SERIF = "'Noto Serif KR', 'Malgun Gothic', Georgia, serif";
const FONT_NUM = "'Outfit', 'Noto Sans KR', sans-serif";

interface ThemeColors {
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  grid: string;
  axis: string;
  gold: string;
  teal: string;
}

function getTheme(dark: boolean): ThemeColors {
  return dark
    ? {
        bg: '#101528',
        panel: '#181f3a',
        ink: '#f6f1e4',
        muted: '#a9a496',
        grid: '#2a3357',
        axis: '#49547d',
        gold: '#e7c572',
        teal: '#5dc2a6',
      }
    : {
        bg: '#fffdf8',
        panel: '#f7f3ea',
        ink: '#141a33',
        muted: '#6f6b5f',
        grid: '#ebe4d4',
        axis: '#c9bfa8',
        gold: '#a9853f',
        teal: '#2e7a57',
      };
}

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function niceTicks(minVal: number, maxVal: number, count = 5): { min: number; max: number; ticks: number[] } {
  let lo = Math.min(minVal, 0);
  let hi = Math.max(maxVal, 0);
  if (minVal > 0 && maxVal > 0 && minVal / maxVal > 0.65 && maxVal - minVal < maxVal) {
    // 항상 0 기준선을 쓰는 막대·선형 차트의 왜곡을 줄이기 위해 0 포함을 기본으로 둔다.
    lo = 0;
  }
  if (lo === hi) {
    hi = lo === 0 ? 10 : lo + Math.abs(lo) * 0.2 || 10;
  }
  const span = hi - lo;
  const rawStep = span / Math.max(2, count);
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const stepFactor = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = stepFactor * mag;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < 1e-10 ? 0 : Number(v.toFixed(6)));
  }
  return { min: niceMin, max: niceMax, ticks };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

interface TooltipInfo {
  x: number;
  y: number;
  title: string;
  lines: string[];
}

interface ChartSvgProps {
  table: DataTable;
  config: ChartConfig;
}

export const ChartSvg = forwardRef<SVGSVGElement, ChartSvgProps>(function ChartSvg(
  { table, config },
  ref,
) {
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(new Set());
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);

  const theme = getTheme(config.darkStage);
  const palette = PALETTES[config.palette]?.colors ?? PALETTES.classic.colors;

  const categoryData = useMemo(() => buildCategorySeries(table, config), [table, config]);
  const scatterData = useMemo(
    () => (config.type === 'scatter' ? buildScatterData(table, config) : null),
    [table, config],
  );
  const histData = useMemo(
    () =>
      config.type === 'histogram'
        ? buildHistogramData(table, config.yCols[0] ?? config.xCol, config.bins)
        : null,
    [table, config],
  );
  const heatData = useMemo(
    () =>
      config.type === 'heatmap'
        ? buildHeatmapData(table, config.xCol, config.heatColCol, config.heatValCol, config.agg)
        : null,
    [table, config],
  );

  function toggleSeries(name: string) {
    setHiddenSeries(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function moveTooltip(e: React.MouseEvent<SVGElement>, title: string, lines: string[]) {
    const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as unknown as SVGSVGElement);
    const rect = svg.getBoundingClientRect();
    setTooltip({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      title,
      lines,
    });
  }

  const visibleSeries = categoryData.series.filter(s => !hiddenSeries.has(s.name));
  const seriesForLegend =
    config.type === 'bar' ||
    config.type === 'hbar' ||
    config.type === 'line' ||
    config.type === 'area'
      ? categoryData.series
      : [];

  const titleText = config.title.trim() || table.title || '데이터 시각화';
  const subText = config.subtitle.trim();

  function renderHeader() {
    return (
      <g>
        <text
          x={36}
          y={40}
          fill={theme.ink}
          fontSize={21}
          fontWeight={700}
          fontFamily={FONT_SERIF}
        >
          {truncateLabel(titleText, 44)}
        </text>
        {subText && (
          <text
            x={36}
            y={62}
            fill={theme.muted}
            fontSize={12.5}
            fontFamily={FONT_SANS}
          >
            {truncateLabel(subText, 72)}
          </text>
        )}
        {seriesForLegend.length > 0 && (
          <g transform={`translate(${SVG_W - 36}, 34)`}>
            {(() => {
              let cursor = 0;
              return [...seriesForLegend].reverse().map(s => {
                const idx = seriesForLegend.findIndex(item => item.name === s.name);
                const color = palette[idx % palette.length];
                const hidden = hiddenSeries.has(s.name);
                const label = truncateLabel(s.name, 14);
                const itemW = Math.min(130, label.length * 10 + 30);
                cursor -= itemW;
                const xPos = cursor;
                return (
                  <g
                    key={s.name}
                    transform={`translate(${xPos}, 0)`}
                    style={{ cursor: 'pointer', opacity: hidden ? 0.35 : 1 }}
                    onClick={() => toggleSeries(s.name)}
                  >
                    <rect x={0} y={-8} width={12} height={12} rx={3} fill={color} />
                    <text
                      x={18}
                      y={2}
                      fill={theme.ink}
                      fontSize={12}
                      fontWeight={500}
                      fontFamily={FONT_SANS}
                    >
                      {label}
                    </text>
                  </g>
                );
              });
            })()}
          </g>
        )}
      </g>
    );
  }

  function renderEmpty(msg: string) {
    return (
      <text
        x={SVG_W / 2}
        y={SVG_H / 2 + 12}
        textAnchor="middle"
        fill={theme.muted}
        fontSize={15}
        fontFamily={FONT_SANS}
      >
        {msg}
      </text>
    );
  }

  function renderVerticalBar() {
    const cats = categoryData.categories;
    if (cats.length === 0 || visibleSeries.length === 0) {
      return renderEmpty('표시할 데이터 또는 값(Y축) 컬럼을 선택해 주세요.');
    }

    const angled = cats.length > 8;
    const pad = { top: 88, right: 36, bottom: angled ? 96 : 64, left: 78 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    let minVal = 0;
    let maxVal = 0;
    if (config.stacked) {
      cats.forEach((_, cIdx) => {
        let posSum = 0;
        let negSum = 0;
        visibleSeries.forEach(s => {
          const v = s.values[cIdx] ?? 0;
          if (v >= 0) posSum += v;
          else negSum += v;
        });
        if (posSum > maxVal) maxVal = posSum;
        if (negSum < minVal) minVal = negSum;
      });
    } else {
      visibleSeries.forEach(s => {
        s.values.forEach(v => {
          if (v > maxVal) maxVal = v;
          if (v < minVal) minVal = v;
        });
      });
    }

    const { min, max, ticks } = niceTicks(minVal, maxVal, 5);
    const span = max - min || 1;
    const yScale = (v: number) => pad.top + ((max - v) / span) * plotH;
    const baseZeroY = yScale(0);
    const groupW = plotW / cats.length;
    const barGroupW = Math.min(groupW * 0.72, config.stacked ? 68 : 88);

    return (
      <g>
        {ticks.map(t => {
          const y = yScale(t);
          return (
            <g key={t}>
              {config.showGrid && (
                <line
                  x1={pad.left}
                  y1={y}
                  x2={SVG_W - pad.right}
                  y2={y}
                  stroke={t === 0 ? theme.axis : theme.grid}
                  strokeWidth={t === 0 ? 1.4 : 1}
                />
              )}
              <text
                x={pad.left - 10}
                y={y + 4}
                textAnchor="end"
                fill={theme.muted}
                fontSize={11.5}
                fontFamily={FONT_NUM}
              >
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        {cats.map((cat, cIdx) => {
          const cx = pad.left + (cIdx + 0.5) * groupW;
          let posAcc = 0;
          let negAcc = 0;

          return (
            <g key={`${cat}-${cIdx}`}>
              {visibleSeries.map(s => {
                const sOrigIdx = categoryData.series.findIndex(item => item.name === s.name);
                const color = palette[sOrigIdx % palette.length];
                const val = s.values[cIdx] ?? 0;

                let bx = 0;
                let bw = 0;
                let by = 0;
                let bh = 0;

                if (config.stacked) {
                  bw = barGroupW;
                  bx = cx - bw / 2;
                  if (val >= 0) {
                    const topY = yScale(posAcc + val);
                    const botY = yScale(posAcc);
                    posAcc += val;
                    by = topY;
                    bh = Math.max(1, botY - topY);
                  } else {
                    const topY = yScale(negAcc);
                    const botY = yScale(negAcc + val);
                    negAcc += val;
                    by = topY;
                    bh = Math.max(1, botY - topY);
                  }
                } else {
                  const subCount = visibleSeries.length;
                  const gap = subCount > 1 ? 3 : 0;
                  bw = Math.max(6, (barGroupW - gap * (subCount - 1)) / subCount);
                  const subIdx = visibleSeries.indexOf(s);
                  bx = cx - barGroupW / 2 + subIdx * (bw + gap);
                  const valY = yScale(val);
                  by = val >= 0 ? valY : baseZeroY;
                  bh = Math.max(1, Math.abs(valY - baseZeroY));
                }

                return (
                  <g key={s.name}>
                    <rect
                      x={bx}
                      y={by}
                      width={bw}
                      height={bh}
                      rx={config.stacked ? 2 : 4}
                      fill={color}
                      style={{ cursor: 'pointer' }}
                      onMouseMove={e =>
                        moveTooltip(e, cat, [`${s.name}: ${formatExactNumber(val)}`])
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                    {config.showValues && !config.stacked && bh > 14 && (
                      <text
                        x={bx + bw / 2}
                        y={val >= 0 ? by - 6 : by + bh + 13}
                        textAnchor="middle"
                        fill={theme.ink}
                        fontSize={10.5}
                        fontWeight={600}
                        fontFamily={FONT_NUM}
                      >
                        {formatCompactNumber(val)}
                      </text>
                    )}
                  </g>
                );
              })}

              {config.showValues && config.stacked && (
                <text
                  x={cx}
                  y={yScale(posAcc) - 6}
                  textAnchor="middle"
                  fill={theme.ink}
                  fontSize={11}
                  fontWeight={600}
                  fontFamily={FONT_NUM}
                >
                  {formatCompactNumber(posAcc)}
                </text>
              )}

              <text
                x={cx}
                y={SVG_H - pad.bottom + 18}
                textAnchor={angled ? 'end' : 'middle'}
                transform={angled ? `rotate(-30 ${cx} ${SVG_H - pad.bottom + 18})` : undefined}
                fill={theme.muted}
                fontSize={11.5}
                fontFamily={FONT_SANS}
              >
                {truncateLabel(cat, angled ? 12 : 10)}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  function renderHorizontalBar() {
    const cats = categoryData.categories;
    if (cats.length === 0 || visibleSeries.length === 0) {
      return renderEmpty('표시할 데이터 또는 값 컬럼을 선택해 주세요.');
    }

    const pad = { top: 88, right: 64, bottom: 48, left: 168 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    let minVal = 0;
    let maxVal = 0;
    if (config.stacked) {
      cats.forEach((_, cIdx) => {
        const sum = visibleSeries.reduce((a, s) => a + Math.max(0, s.values[cIdx] ?? 0), 0);
        if (sum > maxVal) maxVal = sum;
      });
    } else {
      visibleSeries.forEach(s => {
        s.values.forEach(v => {
          if (v > maxVal) maxVal = v;
          if (v < minVal) minVal = v;
        });
      });
    }

    const { min, max, ticks } = niceTicks(minVal, maxVal, 5);
    const span = max - min || 1;
    const xScale = (v: number) => pad.left + ((v - min) / span) * plotW;
    const baseZeroX = xScale(0);
    const rowH = plotH / cats.length;
    const groupH = Math.min(rowH * 0.72, config.stacked ? 30 : 38);

    return (
      <g>
        {ticks.map(t => {
          const x = xScale(t);
          return (
            <g key={t}>
              {config.showGrid && (
                <line
                  x1={x}
                  y1={pad.top}
                  x2={x}
                  y2={SVG_H - pad.bottom}
                  stroke={t === 0 ? theme.axis : theme.grid}
                  strokeWidth={t === 0 ? 1.4 : 1}
                />
              )}
              <text
                x={x}
                y={SVG_H - pad.bottom + 18}
                textAnchor="middle"
                fill={theme.muted}
                fontSize={11.5}
                fontFamily={FONT_NUM}
              >
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        {cats.map((cat, cIdx) => {
          const cy = pad.top + (cIdx + 0.5) * rowH;
          let acc = 0;

          return (
            <g key={`${cat}-${cIdx}`}>
              <text
                x={pad.left - 12}
                y={cy + 4}
                textAnchor="end"
                fill={theme.ink}
                fontSize={12}
                fontFamily={FONT_SANS}
              >
                {truncateLabel(cat, 15)}
              </text>

              {visibleSeries.map(s => {
                const sOrigIdx = categoryData.series.findIndex(item => item.name === s.name);
                const color = palette[sOrigIdx % palette.length];
                const val = s.values[cIdx] ?? 0;

                let bx = 0;
                let by = 0;
                let bw = 0;
                let bh = 0;

                if (config.stacked) {
                  bh = groupH;
                  by = cy - bh / 2;
                  const startX = xScale(acc);
                  const endX = xScale(acc + Math.max(0, val));
                  acc += Math.max(0, val);
                  bx = startX;
                  bw = Math.max(1, endX - startX);
                } else {
                  const subCount = visibleSeries.length;
                  const gap = subCount > 1 ? 2 : 0;
                  bh = Math.max(5, (groupH - gap * (subCount - 1)) / subCount);
                  const subIdx = visibleSeries.indexOf(s);
                  by = cy - groupH / 2 + subIdx * (bh + gap);
                  const valX = xScale(val);
                  bx = val >= 0 ? baseZeroX : valX;
                  bw = Math.max(1, Math.abs(valX - baseZeroX));
                }

                return (
                  <g key={s.name}>
                    <rect
                      x={bx}
                      y={by}
                      width={bw}
                      height={bh}
                      rx={3}
                      fill={color}
                      style={{ cursor: 'pointer' }}
                      onMouseMove={e =>
                        moveTooltip(e, cat, [`${s.name}: ${formatExactNumber(val)}`])
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                    {config.showValues && !config.stacked && (
                      <text
                        x={val >= 0 ? bx + bw + 6 : bx - 6}
                        y={by + bh / 2 + 4}
                        textAnchor={val >= 0 ? 'start' : 'end'}
                        fill={theme.ink}
                        fontSize={10.5}
                        fontWeight={600}
                        fontFamily={FONT_NUM}
                      >
                        {formatCompactNumber(val)}
                      </text>
                    )}
                  </g>
                );
              })}

              {config.showValues && config.stacked && (
                <text
                  x={xScale(acc) + 6}
                  y={cy + 4}
                  fill={theme.ink}
                  fontSize={11}
                  fontWeight={600}
                  fontFamily={FONT_NUM}
                >
                  {formatCompactNumber(acc)}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  }

  function renderLineOrArea(isArea: boolean) {
    const cats = categoryData.categories;
    if (cats.length === 0 || visibleSeries.length === 0) {
      return renderEmpty('표시할 데이터 또는 값 컬럼을 선택해 주세요.');
    }

    const angled = cats.length > 8;
    const pad = { top: 88, right: 36, bottom: angled ? 96 : 64, left: 78 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    let minVal = 0;
    let maxVal = 0;
    if (isArea && config.stacked) {
      cats.forEach((_, cIdx) => {
        const sum = visibleSeries.reduce((a, s) => a + Math.max(0, s.values[cIdx] ?? 0), 0);
        if (sum > maxVal) maxVal = sum;
      });
    } else {
      visibleSeries.forEach(s => {
        s.values.forEach(v => {
          if (v > maxVal) maxVal = v;
          if (v < minVal) minVal = v;
        });
      });
    }

    const { min, max, ticks } = niceTicks(minVal, maxVal, 5);
    const span = max - min || 1;
    const yScale = (v: number) => pad.top + ((max - v) / span) * plotH;
    const xAt = (i: number) =>
      cats.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (cats.length - 1)) * plotW;
    const baseZeroY = yScale(0);

    const cumulative = Array(cats.length).fill(0);

    return (
      <g>
        {ticks.map(t => {
          const y = yScale(t);
          return (
            <g key={t}>
              {config.showGrid && (
                <line
                  x1={pad.left}
                  y1={y}
                  x2={SVG_W - pad.right}
                  y2={y}
                  stroke={t === 0 ? theme.axis : theme.grid}
                  strokeWidth={t === 0 ? 1.4 : 1}
                />
              )}
              <text
                x={pad.left - 10}
                y={y + 4}
                textAnchor="end"
                fill={theme.muted}
                fontSize={11.5}
                fontFamily={FONT_NUM}
              >
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        {cats.map((cat, i) => {
          // X축 라벨이 너무 빽빽하지 않게 최대 14개 정도만 표시
          const step = Math.max(1, Math.ceil(cats.length / 14));
          if (i % step !== 0 && i !== cats.length - 1) return null;
          const x = xAt(i);
          return (
            <text
              key={`${cat}-${i}`}
              x={x}
              y={SVG_H - pad.bottom + 20}
              textAnchor={angled ? 'end' : 'middle'}
              transform={angled ? `rotate(-30 ${x} ${SVG_H - pad.bottom + 20})` : undefined}
              fill={theme.muted}
              fontSize={11.5}
              fontFamily={FONT_SANS}
            >
              {truncateLabel(cat, 11)}
            </text>
          );
        })}

        {visibleSeries.map(s => {
          const sOrigIdx = categoryData.series.findIndex(item => item.name === s.name);
          const color = palette[sOrigIdx % palette.length];
          const prevBase = [...cumulative];
          const topVals = s.values.map((v, i) => {
            if (isArea && config.stacked) {
              cumulative[i] += Math.max(0, v);
              return cumulative[i];
            }
            return v;
          });

          const pts = topVals.map((v, i) => `${xAt(i)},${yScale(v)}`).join(' ');
          const areaPath =
            isArea && topVals.length > 0
              ? [
                  `M ${xAt(0)},${yScale(topVals[0])}`,
                  ...topVals.slice(1).map((v, idx) => `L ${xAt(idx + 1)},${yScale(v)}`),
                  ...prevBase
                    .slice()
                    .reverse()
                    .map((bv, revIdx) => {
                      const origI = prevBase.length - 1 - revIdx;
                      const yBase = config.stacked ? yScale(bv) : baseZeroY;
                      return `L ${xAt(origI)},${yBase}`;
                    }),
                  'Z',
                ].join(' ')
              : '';

          return (
            <g key={s.name}>
              {isArea && areaPath && (
                <path d={areaPath} fill={color} fillOpacity={config.stacked ? 0.55 : 0.18} />
              )}
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={2.8}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={pts}
              />
              {topVals.map((v, i) => {
                const rawVal = s.values[i] ?? 0;
                const px = xAt(i);
                const py = yScale(v);
                return (
                  <g key={i}>
                    <circle
                      cx={px}
                      cy={py}
                      r={cats.length > 30 ? 3 : 4.5}
                      fill={theme.bg}
                      stroke={color}
                      strokeWidth={2.4}
                      style={{ cursor: 'pointer' }}
                      onMouseMove={e =>
                        moveTooltip(e, cats[i], [`${s.name}: ${formatExactNumber(rawVal)}`])
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                    {config.showValues && cats.length <= 16 && (
                      <text
                        x={px}
                        y={py - 10}
                        textAnchor="middle"
                        fill={theme.ink}
                        fontSize={10.5}
                        fontWeight={600}
                        fontFamily={FONT_NUM}
                      >
                        {formatCompactNumber(rawVal)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>
    );
  }

  function renderPie() {
    const cats = categoryData.categories;
    const firstSeries = categoryData.series[0];
    if (cats.length === 0 || !firstSeries) {
      return renderEmpty('파이 차트에 표시할 범주(X축)와 값 컬럼을 선택해 주세요.');
    }

    const slices = cats
      .map((cat, i) => ({ label: cat, value: firstSeries.values[i] ?? 0 }))
      .filter(s => s.value > 0);
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    if (slices.length === 0 || total <= 0) {
      return renderEmpty('0보다 큰 양수 값이 있어야 파이·도넛 차트를 그릴 수 있어요.');
    }

    const cx = 300;
    const cy = 290;
    const outerR = 178;
    const innerR = config.donut ? 98 : 0;

    function polar(r: number, angleDeg: number): [number, number] {
      const rad = ((angleDeg - 90) * Math.PI) / 180;
      return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
    }

    function slicePath(startDeg: number, endDeg: number): string {
      if (endDeg - startDeg >= 359.99) {
        const [x1, y1] = polar(outerR, 0);
        const [x2, y2] = polar(outerR, 180);
        if (innerR === 0) {
          return `M ${x1} ${y1} A ${outerR} ${outerR} 0 1 1 ${x2} ${y2} A ${outerR} ${outerR} 0 1 1 ${x1} ${y1} Z`;
        }
        const [ix1, iy1] = polar(innerR, 0);
        const [ix2, iy2] = polar(innerR, 180);
        return [
          `M ${x1} ${y1} A ${outerR} ${outerR} 0 1 1 ${x2} ${y2} A ${outerR} ${outerR} 0 1 1 ${x1} ${y1}`,
          `M ${ix1} ${iy1} A ${innerR} ${innerR} 0 1 0 ${ix2} ${iy2} A ${innerR} ${innerR} 0 1 0 ${ix1} ${iy1} Z`,
        ].join(' ');
      }
      const [sx, sy] = polar(outerR, startDeg);
      const [ex, ey] = polar(outerR, endDeg);
      const large = endDeg - startDeg > 180 ? 1 : 0;
      if (innerR === 0) {
        return `M ${cx} ${cy} L ${sx} ${sy} A ${outerR} ${outerR} 0 ${large} 1 ${ex} ${ey} Z`;
      }
      const [isx, isy] = polar(innerR, endDeg);
      const [iex, iey] = polar(innerR, startDeg);
      return `M ${sx} ${sy} A ${outerR} ${outerR} 0 ${large} 1 ${ex} ${ey} L ${isx} ${isy} A ${innerR} ${innerR} 0 ${large} 0 ${iex} ${iey} Z`;
    }

    let cursorDeg = 0;

    return (
      <g>
        {slices.map((s, idx) => {
          const deg = (s.value / total) * 360;
          const start = cursorDeg;
          const end = cursorDeg + deg;
          cursorDeg = end;
          const pct = (s.value / total) * 100;
          const midDeg = start + deg / 2;
          const [lx, ly] = polar(config.donut ? (outerR + innerR) / 2 : outerR * 0.68, midDeg);
          const color = palette[idx % palette.length];

          return (
            <g key={`${s.label}-${idx}`}>
              <path
                d={slicePath(start, end)}
                fill={color}
                stroke={theme.bg}
                strokeWidth={2}
                style={{ cursor: 'pointer' }}
                onMouseMove={e =>
                  moveTooltip(e, s.label, [
                    `${firstSeries.name}: ${formatExactNumber(s.value)}`,
                    `비율: ${pct.toFixed(1)}%`,
                  ])
                }
                onMouseLeave={() => setTooltip(null)}
              />
              {config.showValues && pct >= 5.5 && (
                <text
                  x={lx}
                  y={ly + 4}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={12}
                  fontWeight={700}
                  fontFamily={FONT_NUM}
                  style={{ pointerEvents: 'none' }}
                >
                  {pct.toFixed(1)}%
                </text>
              )}
            </g>
          );
        })}

        {config.donut && (
          <g>
            <text
              x={cx}
              y={cy - 6}
              textAnchor="middle"
              fill={theme.muted}
              fontSize={12}
              fontFamily={FONT_SANS}
            >
              합계
            </text>
            <text
              x={cx}
              y={cy + 20}
              textAnchor="middle"
              fill={theme.ink}
              fontSize={22}
              fontWeight={700}
              fontFamily={FONT_NUM}
            >
              {formatCompactNumber(total)}
            </text>
          </g>
        )}

        {/* 오른쪽 항목별 범례 */}
        <g transform="translate(535, 108)">
          {slices.slice(0, 13).map((s, idx) => {
            const y = idx * 29;
            const pct = (s.value / total) * 100;
            const color = palette[idx % palette.length];
            return (
              <g key={`${s.label}-${idx}`} transform={`translate(0, ${y})`}>
                <rect x={0} y={-9} width={13} height={13} rx={3.5} fill={color} />
                <text
                  x={22}
                  y={2}
                  fill={theme.ink}
                  fontSize={12.5}
                  fontWeight={500}
                  fontFamily={FONT_SANS}
                >
                  {truncateLabel(s.label, 14)}
                </text>
                <text
                  x={340}
                  y={2}
                  textAnchor="end"
                  fill={theme.muted}
                  fontSize={12}
                  fontFamily={FONT_NUM}
                >
                  {formatCompactNumber(s.value)} ({pct.toFixed(1)}%)
                </text>
              </g>
            );
          })}
          {slices.length > 13 && (
            <text x={0} y={13 * 29 + 6} fill={theme.muted} fontSize={12} fontFamily={FONT_SANS}>
              외 {slices.length - 13}개 항목…
            </text>
          )}
        </g>
      </g>
    );
  }

  function renderScatter() {
    if (!scatterData || scatterData.points.length === 0) {
      return renderEmpty('산점도는 X축과 Y축에 모두 숫자 컬럼을 골라야 그릴 수 있어요.');
    }

    const { points, regression } = scatterData;
    const pad = { top: 88, right: 44, bottom: 68, left: 82 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    let minX = Math.min(...points.map(p => p.x));
    let maxX = Math.max(...points.map(p => p.x));
    let minY = Math.min(...points.map(p => p.y));
    let maxY = Math.max(...points.map(p => p.y));
    if (minX === maxX) { minX -= 1; maxX += 1; }
    if (minY === maxY) { minY -= 1; maxY += 1; }

    const xPad = (maxX - minX) * 0.08;
    const yPad = (maxY - minY) * 0.08;
    const xTicks = niceTicks(minX - xPad, maxX + xPad, 5);
    const yTicks = niceTicks(minY - yPad, maxY + yPad, 5);

    const xScale = (v: number) => pad.left + ((v - xTicks.min) / (xTicks.max - xTicks.min || 1)) * plotW;
    const yScale = (v: number) => pad.top + ((yTicks.max - v) / (yTicks.max - yTicks.min || 1)) * plotH;

    const groups = Array.from(new Set(points.map(p => p.group)));
    const minSize = Math.min(...points.map(p => p.size));
    const maxSize = Math.max(...points.map(p => p.size));
    const hasBubble = config.sizeCol >= 0 && maxSize > minSize;

    const xName = table.headers[config.xCol] ?? 'X';
    const yName = table.headers[config.yCols[0] ?? config.xCol] ?? 'Y';

    return (
      <g>
        {yTicks.ticks.map(t => {
          const y = yScale(t);
          return (
            <g key={`y-${t}`}>
              {config.showGrid && (
                <line x1={pad.left} y1={y} x2={SVG_W - pad.right} y2={y} stroke={theme.grid} />
              )}
              <text x={pad.left - 10} y={y + 4} textAnchor="end" fill={theme.muted} fontSize={11.5} fontFamily={FONT_NUM}>
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        {xTicks.ticks.map(t => {
          const x = xScale(t);
          return (
            <g key={`x-${t}`}>
              {config.showGrid && (
                <line x1={x} y1={pad.top} x2={x} y2={SVG_H - pad.bottom} stroke={theme.grid} />
              )}
              <text x={x} y={SVG_H - pad.bottom + 18} textAnchor="middle" fill={theme.muted} fontSize={11.5} fontFamily={FONT_NUM}>
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        <text x={pad.left + plotW / 2} y={SVG_H - 18} textAnchor="middle" fill={theme.ink} fontSize={12.5} fontWeight={600} fontFamily={FONT_SANS}>
          {xName}
        </text>
        <text
          x={22}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          transform={`rotate(-90 22 ${pad.top + plotH / 2})`}
          fill={theme.ink}
          fontSize={12.5}
          fontWeight={600}
          fontFamily={FONT_SANS}
        >
          {yName}
        </text>

        {config.showTrend && regression && (
          <g>
            <line
              x1={xScale(xTicks.min)}
              y1={yScale(regression.slope * xTicks.min + regression.intercept)}
              x2={xScale(xTicks.max)}
              y2={yScale(regression.slope * xTicks.max + regression.intercept)}
              stroke={theme.gold}
              strokeWidth={2.2}
              strokeDasharray="6 4"
            />
            <rect x={SVG_W - pad.right - 164} y={pad.top + 8} width={156} height={28} rx={8} fill={theme.panel} stroke={theme.grid} />
            <text
              x={SVG_W - pad.right - 86}
              y={pad.top + 26}
              textAnchor="middle"
              fill={theme.ink}
              fontSize={11.5}
              fontWeight={600}
              fontFamily={FONT_NUM}
            >
              r = {regression.r.toFixed(3)} · R² = {regression.r2.toFixed(3)}
            </text>
          </g>
        )}

        {points.map((p, idx) => {
          const gIdx = groups.indexOf(p.group);
          const color = palette[Math.max(0, gIdx) % palette.length];
          const r = hasBubble
            ? 5 + ((p.size - minSize) / (maxSize - minSize)) * 16
            : 6;
          return (
            <circle
              key={idx}
              cx={xScale(p.x)}
              cy={yScale(p.y)}
              r={r}
              fill={color}
              fillOpacity={0.78}
              stroke={theme.bg}
              strokeWidth={1.4}
              style={{ cursor: 'pointer' }}
              onMouseMove={e =>
                moveTooltip(e, p.label, [
                  `${xName}: ${formatExactNumber(p.x)}`,
                  `${yName}: ${formatExactNumber(p.y)}`,
                  ...(config.groupCol >= 0 ? [`그룹: ${p.group}`] : []),
                  ...(hasBubble ? [`크기: ${formatExactNumber(p.size)}`] : []),
                ])
              }
              onMouseLeave={() => setTooltip(null)}
            />
          );
        })}
      </g>
    );
  }

  function renderHistogram() {
    if (!histData || histData.bins.length === 0) {
      return renderEmpty('히스토그램은 숫자 컬럼을 선택해야 분포를 그릴 수 있어요.');
    }

    const pad = { top: 88, right: 36, bottom: 72, left: 74 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    const maxCount = Math.max(...histData.bins.map(b => b.count), 1);
    const { max, ticks } = niceTicks(0, maxCount, 5);
    const yScale = (c: number) => pad.top + ((max - c) / (max || 1)) * plotH;
    const binW = plotW / histData.bins.length;

    const minX = histData.min;
    const maxX = histData.max === histData.min ? histData.min + 1 : histData.max;
    const xValScale = (v: number) => pad.left + ((v - minX) / (maxX - minX)) * plotW;

    return (
      <g>
        {ticks.map(t => {
          const y = yScale(t);
          return (
            <g key={t}>
              {config.showGrid && (
                <line x1={pad.left} y1={y} x2={SVG_W - pad.right} y2={y} stroke={t === 0 ? theme.axis : theme.grid} />
              )}
              <text x={pad.left - 10} y={y + 4} textAnchor="end" fill={theme.muted} fontSize={11.5} fontFamily={FONT_NUM}>
                {formatCompactNumber(t)}
              </text>
            </g>
          );
        })}

        {histData.bins.map((b, i) => {
          const bx = pad.left + i * binW + 1.5;
          const bw = Math.max(4, binW - 3);
          const by = yScale(b.count);
          const bh = Math.max(1, yScale(0) - by);
          return (
            <g key={i}>
              <rect
                x={bx}
                y={by}
                width={bw}
                height={bh}
                rx={3}
                fill={palette[0]}
                fillOpacity={0.86}
                style={{ cursor: 'pointer' }}
                onMouseMove={e =>
                  moveTooltip(e, `구간 ${b.label}`, [
                    `빈도(건수): ${b.count.toLocaleString()}건`,
                    `비율: ${((b.count / histData.total) * 100).toFixed(1)}%`,
                  ])
                }
                onMouseLeave={() => setTooltip(null)}
              />
              {config.showValues && b.count > 0 && bw > 22 && (
                <text
                  x={bx + bw / 2}
                  y={by - 6}
                  textAnchor="middle"
                  fill={theme.ink}
                  fontSize={10.5}
                  fontWeight={600}
                  fontFamily={FONT_NUM}
                >
                  {b.count}
                </text>
              )}
              {(histData.bins.length <= 12 || i % 2 === 0) && (
                <text
                  x={bx + bw / 2}
                  y={SVG_H - pad.bottom + 18}
                  textAnchor="middle"
                  fill={theme.muted}
                  fontSize={10.5}
                  fontFamily={FONT_NUM}
                >
                  {formatCompactNumber(b.x0)}
                </text>
              )}
            </g>
          );
        })}

        {config.showTrend && histData.total > 0 && (
          <g>
            <line
              x1={xValScale(histData.mean)}
              y1={pad.top}
              x2={xValScale(histData.mean)}
              y2={SVG_H - pad.bottom}
              stroke={theme.gold}
              strokeWidth={2.2}
              strokeDasharray="6 4"
            />
            <line
              x1={xValScale(histData.median)}
              y1={pad.top}
              x2={xValScale(histData.median)}
              y2={SVG_H - pad.bottom}
              stroke={theme.teal}
              strokeWidth={2.2}
              strokeDasharray="3 3"
            />
            <text x={SVG_W - pad.right} y={40} textAnchor="end" fill={theme.gold} fontSize={12} fontWeight={600} fontFamily={FONT_NUM}>
              ― 평균 {formatCompactNumber(histData.mean)}   · · 중앙값 {formatCompactNumber(histData.median)}
            </text>
          </g>
        )}
      </g>
    );
  }

  function renderHeatmap() {
    if (!heatData || heatData.rowLabels.length === 0 || heatData.colLabels.length === 0) {
      return renderEmpty('히트맵에 표시할 행·열 컬럼을 선택해 주세요.');
    }

    const pad = { top: 108, right: 36, bottom: 48, left: 136 };
    const plotW = SVG_W - pad.left - pad.right;
    const plotH = SVG_H - pad.top - pad.bottom;

    const rowsN = heatData.rowLabels.length;
    const colsN = heatData.colLabels.length;
    const cellW = plotW / colsN;
    const cellH = plotH / rowsN;
    const baseHex = palette[0];
    const lightBg = config.darkStage ? '#1f2848' : '#f3eee2';
    const valSpan = heatData.max - heatData.min || 1;

    return (
      <g>
        {heatData.colLabels.map((ck, cIdx) => (
          <text
            key={`col-${cIdx}`}
            x={pad.left + (cIdx + 0.5) * cellW}
            y={pad.top - 12}
            textAnchor="middle"
            fill={theme.ink}
            fontSize={11.5}
            fontWeight={600}
            fontFamily={FONT_SANS}
          >
            {truncateLabel(ck, colsN > 8 ? 6 : 10)}
          </text>
        ))}

        {heatData.rowLabels.map((rk, rIdx) => (
          <g key={`row-${rIdx}`}>
            <text
              x={pad.left - 10}
              y={pad.top + (rIdx + 0.5) * cellH + 4}
              textAnchor="end"
              fill={theme.ink}
              fontSize={11.5}
              fontFamily={FONT_SANS}
            >
              {truncateLabel(rk, 13)}
            </text>
            {heatData.colLabels.map((ck, cIdx) => {
              const val = heatData.matrix[rIdx][cIdx];
              const ratio = val === null ? 0 : (val - heatData.min) / valSpan;
              const fill = val === null ? theme.panel : lerpHex(lightBg, baseHex, 0.14 + ratio * 0.86);
              const textColor = ratio > 0.55 ? '#ffffff' : theme.ink;
              const x = pad.left + cIdx * cellW + 1.5;
              const y = pad.top + rIdx * cellH + 1.5;
              const w = Math.max(4, cellW - 3);
              const h = Math.max(4, cellH - 3);
              return (
                <g key={`cell-${rIdx}-${cIdx}`}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={4}
                    fill={fill}
                    style={{ cursor: 'pointer' }}
                    onMouseMove={e =>
                      moveTooltip(e, `${rk} × ${ck}`, [
                        val === null ? '데이터 없음' : `값: ${formatExactNumber(val)}`,
                      ])
                    }
                    onMouseLeave={() => setTooltip(null)}
                  />
                  {config.showValues && val !== null && cellW > 36 && cellH > 22 && (
                    <text
                      x={x + w / 2}
                      y={y + h / 2 + 4}
                      textAnchor="middle"
                      fill={textColor}
                      fontSize={10.5}
                      fontWeight={600}
                      fontFamily={FONT_NUM}
                      style={{ pointerEvents: 'none' }}
                    >
                      {formatCompactNumber(val)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </g>
    );
  }

  return (
    <div className="chart-canvas-wrap">
      <svg
        ref={ref}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        width="100%"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={titleText}
        style={{ display: 'block', borderRadius: 16 }}
      >
        <rect width={SVG_W} height={SVG_H} rx={16} fill={theme.bg} />
        {renderHeader()}
        {config.type === 'bar' && renderVerticalBar()}
        {config.type === 'hbar' && renderHorizontalBar()}
        {config.type === 'line' && renderLineOrArea(false)}
        {config.type === 'area' && renderLineOrArea(true)}
        {config.type === 'pie' && renderPie()}
        {config.type === 'scatter' && renderScatter()}
        {config.type === 'histogram' && renderHistogram()}
        {config.type === 'heatmap' && renderHeatmap()}
      </svg>

      {tooltip && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(tooltip.x + 14, 720),
            top: Math.max(8, tooltip.y - 12),
          }}
        >
          <strong>{tooltip.title}</strong>
          {tooltip.lines.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </div>
      )}
    </div>
  );
});
