import { useEffect, useMemo, useRef, useState } from 'react';
import { useDataStore } from '../store';
import type { AggMethod, ChartType, PaletteId } from '../types';
import {
  PALETTES,
  buildChartSummaryTable,
  buildScatterData,
  formatCompactNumber,
  formatExactNumber,
} from '../lib/charts';
import { buildCsvString, downloadBlob, sanitizeFileName } from '../lib/io';
import { profileColumns } from '../lib/parse';
import { ChartSvg } from './ChartSvg';
import { Icon } from './Icon';

const CHART_TYPES: { id: ChartType; label: string; hint: string; glyph: string }[] = [
  { id: 'bar', label: '세로 막대', hint: '항목 비교 · 누적', glyph: 'M4 20h16M7 20V10h3v10M13 20V5h3v15' },
  { id: 'hbar', label: '가로 막대', hint: '긴 이름 · 순위', glyph: 'M4 4v16M4 7h12v3H4M4 13h8v3H4' },
  { id: 'line', label: '꺾은선', hint: '추세 · 변화', glyph: 'M4 20h16M5 15l5-5 4 3 5-7' },
  { id: 'area', label: '영역', hint: '볼륨 · 누적 추이', glyph: 'M4 20h16M5 16l5-6 4 3 5-7v14H5z' },
  { id: 'pie', label: '파이 · 도넛', hint: '구성 비율', glyph: 'M12 3a9 9 0 1 0 9 9h-9zM14 3.2A9 9 0 0 1 20.8 10H14z' },
  { id: 'scatter', label: '산점도 · 버블', hint: '상관관계 분석', glyph: 'M4 20h16M4 4v16M8 15h.01M12 10h.01M16 7h.01M17 14h.01' },
  { id: 'histogram', label: '히스토그램', hint: '구간별 분포', glyph: 'M4 20h16M5 20v-4h3v4M8 20V9h4v11M12 20V6h4v14M16 20v-7h3v7' },
  { id: 'heatmap', label: '교차 히트맵', hint: '2차원 밀도·교차표', glyph: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
];

export function Visualizer() {
  const { table, chartConfig, setChartConfig, resetChartAuto, setStep } = useDataStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const fullSvgRef = useRef<SVGSVGElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const profiles = useMemo(() => (table ? profileColumns(table) : []), [table]);

  const kpiInfo = useMemo(() => {
    if (!table) return null;
    if (chartConfig.type === 'scatter') {
      const sc = buildScatterData(table, chartConfig);
      return {
        mode: 'scatter' as const,
        count: sc.points.length,
        r: sc.regression?.r ?? null,
        r2: sc.regression?.r2 ?? null,
      };
    }

    const activeY =
      chartConfig.type === 'histogram'
        ? (chartConfig.yCols[0] ?? chartConfig.xCol)
        : chartConfig.yCols[0];
    const prof = activeY !== undefined ? profiles[activeY] : undefined;
    return {
      mode: 'numeric' as const,
      rows: table.rows.length,
      colName: prof?.name ?? '건수',
      sum: prof?.sum,
      mean: prof?.mean,
      median: prof?.median,
      min: prof?.min,
      max: prof?.max,
    };
  }, [table, chartConfig, profiles]);

  if (!table) {
    return (
      <section className="panel empty">
        <span className="empty-icon">
          <Icon name="chart" size={28} />
        </span>
        <h2>시각화할 데이터가 아직 없어요</h2>
        <p className="sub">먼저 1단계에서 파일을 불러오거나 2단계에서 데이터를 준비해 주세요.</p>
        <button type="button" className="btn primary" onClick={() => setStep('import')}>
          <Icon name="upload" size={18} />
          파일 불러오기로 가기
        </button>
      </section>
    );
  }

  const currentTable = table;

  function notify(msg: string) {
    setExportMsg(msg);
    setTimeout(() => setExportMsg(cur => (cur === msg ? null : cur)), 2500);
  }

  function exportSvgFile(svgEl: SVGSVGElement | null) {
    if (!svgEl) return;
    const xml = new XMLSerializer().serializeToString(svgEl);
    const fname = `${sanitizeFileName(chartConfig.title || currentTable.title, 'chart')}.svg`;
    downloadBlob(fname, xml, 'image/svg+xml;charset=utf-8');
    notify(`${fname} 벡터 이미지를 저장했어요.`);
  }

  function exportPngFile(svgEl: SVGSVGElement | null) {
    if (!svgEl) return;
    const xml = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1840;
      canvas.height = 1040;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(pngBlob => {
          if (pngBlob) {
            const fname = `${sanitizeFileName(chartConfig.title || currentTable.title, 'chart')}.png`;
            downloadBlob(fname, pngBlob);
            notify(`${fname} 고해상도(2x) 이미지를 저장했어요.`);
          }
          URL.revokeObjectURL(url);
        }, 'image/png');
      } else {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      notify('PNG 변환 중 오류가 발생했어요. SVG 저장을 이용해 보세요.');
    };
    img.src = url;
  }

  function exportSummaryCsv() {
    const summary = buildChartSummaryTable(currentTable, chartConfig);
    const fname = `${sanitizeFileName(summary.title, 'summary')}.csv`;
    downloadBlob(fname, buildCsvString(summary, false), 'text/csv;charset=utf-8');
    notify(`${fname} 집계표를 저장했어요.`);
  }

  const isCategoryChart =
    chartConfig.type === 'bar' ||
    chartConfig.type === 'hbar' ||
    chartConfig.type === 'line' ||
    chartConfig.type === 'area' ||
    chartConfig.type === 'pie';

  return (
    <div className="stack">
      {/* 8종 차트 타입 선택 스트립 */}
      <section className="panel compact-panel">
        <div className="viz-head-row">
          <div>
            <span className="kicker">Step 03 · Visualize</span>
            <h2>차트 종류 고르기 (8가지 시각화)</h2>
          </div>
          <div className="head-actions">
            <button type="button" className="btn ghost sm" onClick={resetChartAuto}>
              <Icon name="sparkle" size={15} />
              컬럼 자동 추천
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setStep('edit')}>
              <Icon name="edit" size={15} />
              데이터 다시 편집하기
            </button>
          </div>
        </div>

        <div className="chart-type-grid">
          {CHART_TYPES.map(ct => {
            const on = chartConfig.type === ct.id;
            return (
              <button
                key={ct.id}
                type="button"
                className={`chart-type-card ${on ? 'on' : ''}`}
                onClick={() => setChartConfig({ type: ct.id })}
              >
                <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={ct.glyph} />
                </svg>
                <b>{ct.label}</b>
                <small>{ct.hint}</small>
              </button>
            );
          })}
        </div>
      </section>

      {/* KPI 요약 Strip */}
      {kpiInfo && (
        <section className="stats viz-kpi">
          {kpiInfo.mode === 'scatter' ? (
            <>
              <div className="hl">
                <span>유효 좌표 점</span>
                <b>{kpiInfo.count.toLocaleString()}개</b>
              </div>
              <div>
                <span>상관계수 (r)</span>
                <b>{kpiInfo.r !== null ? kpiInfo.r.toFixed(3) : '—'}</b>
              </div>
              <div>
                <span>결정계수 (R²)</span>
                <b>{kpiInfo.r2 !== null ? kpiInfo.r2.toFixed(3) : '—'}</b>
              </div>
              <div>
                <span>해석</span>
                <b style={{ fontSize: 17 }}>
                  {kpiInfo.r === null
                    ? '데이터 부족'
                    : Math.abs(kpiInfo.r) >= 0.7
                      ? kpiInfo.r > 0
                        ? '강한 양의 상관'
                        : '강한 음의 상관'
                      : Math.abs(kpiInfo.r) >= 0.35
                        ? '중간 상관관계'
                        : '약한 상관관계'}
                </b>
              </div>
            </>
          ) : (
            <>
              <div className="hl">
                <span>전체 데이터 행</span>
                <b>{kpiInfo.rows.toLocaleString()}</b>
              </div>
              <div>
                <span>{kpiInfo.colName} 합계</span>
                <b>{kpiInfo.sum !== undefined ? formatCompactNumber(kpiInfo.sum) : '—'}</b>
              </div>
              <div>
                <span>평균 / 중앙값</span>
                <b style={{ fontSize: 21 }}>
                  {kpiInfo.mean !== undefined
                    ? `${formatCompactNumber(kpiInfo.mean)} / ${formatCompactNumber(kpiInfo.median ?? 0)}`
                    : '—'}
                </b>
              </div>
              <div>
                <span>최소 ~ 최대</span>
                <b style={{ fontSize: 19 }}>
                  {kpiInfo.min !== undefined && kpiInfo.max !== undefined
                    ? `${formatExactNumber(kpiInfo.min)} ~ ${formatExactNumber(kpiInfo.max)}`
                    : '—'}
                </b>
              </div>
            </>
          )}
        </section>
      )}

      {/* 컨트롤 패널 + 차트 캔버스 */}
      <div className="viz-workspace">
        <aside className="panel viz-controls">
          <div className="stack-sm">
            <label className="select-wrap">
              <span>차트 제목</span>
              <input
                type="text"
                className="input"
                value={chartConfig.title}
                onChange={e => setChartConfig({ title: e.target.value })}
              />
            </label>
            <label className="select-wrap">
              <span>부제목 / 단위 안내</span>
              <input
                type="text"
                className="input"
                value={chartConfig.subtitle}
                onChange={e => setChartConfig({ subtitle: e.target.value })}
              />
            </label>

            {isCategoryChart && (
              <>
                <label className="select-wrap">
                  <span>{chartConfig.type === 'pie' ? '구분 항목 컬럼' : 'X축 (범주 · 날짜)'}</span>
                  <select
                    value={chartConfig.xCol}
                    onChange={e => setChartConfig({ xCol: Number(e.target.value) })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="select-wrap">
                  <span>집계 방식</span>
                  <select
                    value={chartConfig.agg}
                    onChange={e => setChartConfig({ agg: e.target.value as AggMethod })}
                  >
                    <option value="sum">합계 (Sum)</option>
                    <option value="avg">평균 (Avg)</option>
                    <option value="count">개수 (Count)</option>
                    <option value="max">최댓값 (Max)</option>
                    <option value="min">최솟값 (Min)</option>
                    <option value="raw">집계 없이 행 그대로</option>
                  </select>
                </label>

                <div>
                  <span className="field-label">
                    {chartConfig.type === 'pie'
                      ? '값 컬럼 (1개 선택)'
                      : 'Y축 값 컬럼 (여러 개 겹쳐 보기 가능)'}
                  </span>
                  <div className="chips">
                    {currentTable.headers.map((h, i) => {
                      const on = chartConfig.yCols.includes(i);
                      const isNum = profiles[i]?.type === 'number';
                      return (
                        <button
                          key={i}
                          type="button"
                          className={`chip ${on ? 'on' : ''}`}
                          onClick={() => {
                            if (chartConfig.type === 'pie') {
                              setChartConfig({ yCols: [i] });
                            } else {
                              setChartConfig({
                                yCols: on
                                  ? chartConfig.yCols.filter(x => x !== i)
                                  : [...chartConfig.yCols, i],
                              });
                            }
                          }}
                        >
                          {h}
                          {!isNum ? ' (문자)' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="op-grid-2">
                  <label className="select-wrap">
                    <span>정렬 순서</span>
                    <select
                      value={chartConfig.sortBy}
                      onChange={e =>
                        setChartConfig({
                          sortBy: e.target.value as 'none' | 'desc' | 'asc' | 'label',
                        })
                      }
                    >
                      <option value="desc">큰 값 순</option>
                      <option value="asc">작은 값 순</option>
                      <option value="label">이름 가나다 순</option>
                      <option value="none">데이터 원본 순</option>
                    </select>
                  </label>
                  <label className="select-wrap">
                    <span>표시 개수</span>
                    <select
                      value={chartConfig.topN}
                      onChange={e => setChartConfig({ topN: Number(e.target.value) })}
                    >
                      <option value={10}>상위 10개</option>
                      <option value={15}>상위 15개</option>
                      <option value={25}>상위 25개</option>
                      <option value={50}>상위 50개</option>
                      <option value={0}>전체 모두</option>
                    </select>
                  </label>
                </div>

                {chartConfig.topN > 0 && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={chartConfig.groupOthers}
                      onChange={e => setChartConfig({ groupOthers: e.target.checked })}
                    />
                    <span>나머지 항목은 "기타"로 묶기</span>
                  </label>
                )}

                {(chartConfig.type === 'bar' ||
                  chartConfig.type === 'hbar' ||
                  chartConfig.type === 'area') &&
                  chartConfig.yCols.length > 1 && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={chartConfig.stacked}
                        onChange={e => setChartConfig({ stacked: e.target.checked })}
                      />
                      <span>시리즈를 위로 누적(스택)해서 표시</span>
                    </label>
                  )}

                {chartConfig.type === 'pie' && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={chartConfig.donut}
                      onChange={e => setChartConfig({ donut: e.target.checked })}
                    />
                    <span>가운데 구멍 있는 도넛 차트</span>
                  </label>
                )}
              </>
            )}

            {chartConfig.type === 'scatter' && (
              <>
                <label className="select-wrap">
                  <span>X축 (가로 숫자 컬럼)</span>
                  <select
                    value={chartConfig.xCol}
                    onChange={e => setChartConfig({ xCol: Number(e.target.value) })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>Y축 (세로 숫자 컬럼)</span>
                  <select
                    value={chartConfig.yCols[0] ?? 0}
                    onChange={e => setChartConfig({ yCols: [Number(e.target.value)] })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>점 크기(버블, 선택)</span>
                  <select
                    value={chartConfig.sizeCol}
                    onChange={e => setChartConfig({ sizeCol: Number(e.target.value) })}
                  >
                    <option value={-1}>일정한 크기</option>
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>색상 그룹 (선택)</span>
                  <select
                    value={chartConfig.groupCol}
                    onChange={e => setChartConfig({ groupCol: Number(e.target.value) })}
                  >
                    <option value={-1}>그룹 구분 없음</option>
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chartConfig.showTrend}
                    onChange={e => setChartConfig({ showTrend: e.target.checked })}
                  />
                  <span>회귀 추세선 &amp; 상관계수(r) 표시</span>
                </label>
              </>
            )}

            {chartConfig.type === 'histogram' && (
              <>
                <label className="select-wrap">
                  <span>분포를 볼 숫자 컬럼</span>
                  <select
                    value={chartConfig.yCols[0] ?? chartConfig.xCol}
                    onChange={e => setChartConfig({ yCols: [Number(e.target.value)] })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>구간(Bin) 나누기: {chartConfig.bins}개</span>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    value={chartConfig.bins}
                    onChange={e => setChartConfig({ bins: Number(e.target.value) })}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chartConfig.showTrend}
                    onChange={e => setChartConfig({ showTrend: e.target.checked })}
                  />
                  <span>평균 · 중앙값 기준선 표시</span>
                </label>
              </>
            )}

            {chartConfig.type === 'heatmap' && (
              <>
                <label className="select-wrap">
                  <span>행(세로 축) 범주</span>
                  <select
                    value={chartConfig.xCol}
                    onChange={e => setChartConfig({ xCol: Number(e.target.value) })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>열(가로 축) 범주</span>
                  <select
                    value={chartConfig.heatColCol}
                    onChange={e => setChartConfig({ heatColCol: Number(e.target.value) })}
                  >
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>집계 기준</span>
                  <select
                    value={chartConfig.agg}
                    onChange={e => setChartConfig({ agg: e.target.value as AggMethod })}
                  >
                    <option value="count">교차 빈도 (건수)</option>
                    <option value="sum">값 합계</option>
                    <option value="avg">값 평균</option>
                  </select>
                </label>
                {chartConfig.agg !== 'count' && (
                  <label className="select-wrap">
                    <span>색상으로 표현할 숫자 컬럼</span>
                    <select
                      value={chartConfig.heatValCol}
                      onChange={e => setChartConfig({ heatValCol: Number(e.target.value) })}
                    >
                      {currentTable.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            <hr className="divider" />

            <div>
              <span className="field-label">색상 테마</span>
              <div className="palette-list">
                {(Object.keys(PALETTES) as PaletteId[]).map(pid => {
                  const p = PALETTES[pid];
                  const on = chartConfig.palette === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      className={`palette-chip ${on ? 'on' : ''}`}
                      onClick={() => setChartConfig({ palette: pid })}
                    >
                      <span className="swatches">
                        {p.colors.slice(0, 4).map((hex, i) => (
                          <i key={i} style={{ background: hex }} />
                        ))}
                      </span>
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="toggles-col">
              <label className="check">
                <input
                  type="checkbox"
                  checked={chartConfig.showValues}
                  onChange={e => setChartConfig({ showValues: e.target.checked })}
                />
                <span>차트 위에 값 라벨 표시</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={chartConfig.showGrid}
                  onChange={e => setChartConfig({ showGrid: e.target.checked })}
                />
                <span>눈금 격자선 표시</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={chartConfig.darkStage}
                  onChange={e => setChartConfig({ darkStage: e.target.checked })}
                />
                <span>어두운 무대(다크) 배경</span>
              </label>
            </div>
          </div>
        </aside>

        <section className="panel viz-stage">
          <div className="viz-stage-bar">
            <span className="muted" style={{ fontSize: 12.5 }}>
              범례를 클릭하면 시리즈를 켜고 끌 수 있어요 · 마우스를 올리면 상세 수치가 나와요
            </span>
            <div className="head-actions">
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => exportPngFile(svgRef.current)}
              >
                <Icon name="download" size={15} />
                PNG 저장
              </button>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => exportSvgFile(svgRef.current)}
              >
                <Icon name="download" size={15} />
                SVG 저장
              </button>
              <button type="button" className="btn ghost sm" onClick={exportSummaryCsv}>
                <Icon name="table" size={15} />
                집계표 CSV
              </button>
              <button
                type="button"
                className="btn primary sm"
                onClick={() => setFullscreen(true)}
              >
                <Icon name="expand" size={15} />
                크게 보기
              </button>
            </div>
          </div>

          <ChartSvg ref={svgRef} table={currentTable} config={chartConfig} />

          {exportMsg && (
            <div className="notice ok" style={{ marginTop: 12 }}>
              <Icon name="check" size={17} />
              <span>{exportMsg}</span>
            </div>
          )}
        </section>
      </div>

      {fullscreen && (
        <div className="modal-back dark" onClick={() => setFullscreen(false)}>
          <div className="modal viz-modal" onClick={e => e.stopPropagation()}>
            <div className="viz-modal-head">
              <b>{chartConfig.title || currentTable.title}</b>
              <div className="head-actions">
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => exportPngFile(fullSvgRef.current)}
                >
                  <Icon name="download" size={15} />
                  PNG 저장
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setFullscreen(false)}
                  aria-label="닫기"
                >
                  <Icon name="x" />
                </button>
              </div>
            </div>
            <div className="viz-modal-body">
              <ChartSvg ref={fullSvgRef} table={currentTable} config={chartConfig} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
