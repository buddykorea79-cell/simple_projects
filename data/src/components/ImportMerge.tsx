import { useMemo, useRef, useState } from 'react';
import { useDataStore } from '../store';
import type { AppendColumnScope, JoinKind, MergeMode, SourceItem } from '../types';
import { extractFilesFromDataTransfer, readFileToSources } from '../lib/io';
import { mergeTables } from '../lib/merge';
import { materializeSourceTable } from '../lib/parse';
import { createSampleBundles } from '../lib/sample';
import { Icon } from './Icon';

export function ImportMerge() {
  const {
    sources,
    mergeConfig,
    addSources,
    updateSource,
    removeSource,
    moveSource,
    clearSources,
    setMergeConfig,
    applyMergeAndEdit,
  } = useDataStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState('');

  const samples = useMemo(() => createSampleBundles(), []);

  async function ingestFiles(files: File[]) {
    if (files.length === 0) {
      setErrorMsg('불러올 수 있는 데이터 파일(CSV, 엑셀, TSV, JSON)을 찾지 못했어요.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const collected: SourceItem[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const items = await readFileToSources(file);
        collected.push(...items);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : `${file.name} 읽기 실패`);
      }
    }

    if (collected.length > 0) {
      addSources(collected);
      setStatusMsg(
        `${files.length}개 파일에서 ${collected.length}개 데이터 표를 불러왔어요.${
          errors.length > 0 ? ` (${errors.length}개 건너뜀)` : ''
        }`,
      );
    }
    if (errors.length > 0) {
      setErrorMsg(errors.slice(0, 3).join(' · ') + (errors.length > 3 ? ` 외 ${errors.length - 3}건` : ''));
    }
    setLoading(false);
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragActive(false);
    const files = await extractFilesFromDataTransfer(e.dataTransfer);
    await ingestFiles(files);
  }

  function loadSample(bundleId: string) {
    const found = samples.find(b => b.id === bundleId);
    if (!found) return;
    setErrorMsg(null);
    setCustomTitle(found.label.split(' (')[0]);
    addSources(found.sources, true, found.recommendedMerge);
    setStatusMsg(`샘플 "${found.label}"을 불러왔어요. 아래 병합 설정과 미리보기를 확인해 보세요.`);
  }

  const sourceTables = useMemo(
    () =>
      sources.map(src => ({
        src,
        table: materializeSourceTable(src),
      })),
    [sources],
  );

  const enabledCount = sources.filter(s => s.enabled).length;

  const mergePreview = useMemo(() => {
    if (enabledCount === 0) return { table: null, error: null as string | null };
    try {
      const merged = mergeTables(sources, mergeConfig, customTitle || undefined);
      return { table: merged, error: null as string | null };
    } catch (e) {
      return {
        table: null,
        error: e instanceof Error ? e.message : '병합 미리보기를 만들지 못했어요.',
      };
    }
  }, [sources, mergeConfig, customTitle, enabledCount]);

  function handleApply(nextStep: 'edit' | 'visualize') {
    if (!mergePreview.table) return;
    applyMergeAndEdit(mergePreview.table, nextStep);
  }

  const modeCards: { id: MergeMode; title: string; badge: string; desc: string }[] = [
    {
      id: 'append',
      title: '세로로 이어 붙이기 (행 병합)',
      badge: '같은 양식 합치기',
      desc: '지점별·월별 파일처럼 여러 파일의 행을 아래로 계속 이어 붙입니다.',
    },
    {
      id: 'join',
      title: '기준 컬럼으로 합치기 (가로 Key 병합)',
      badge: 'VLOOKUP 방식',
      desc: '사번·ID·상품코드 등 공통 기준 컬럼을 맞춰 오른쪽에 열을 합칩니다.',
    },
    {
      id: 'sideBySide',
      title: '옆으로 나란히 붙이기',
      badge: '행 순서 결합',
      desc: '키 매칭 없이 1행은 1행끼리, 2행은 2행끼리 컬럼을 나란히 붙입니다.',
    },
  ];

  return (
    <div className="stack">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="kicker">Step 01 · Load &amp; Merge</span>
            <h2>폴더 · 파일 불러오기</h2>
            <p className="sub">
              폴더를 통째로 지정하거나 CSV, 엑셀(.xlsx/.xls/.ods), TSV, JSON 파일을 여러 개 올려 하나로 합칠 수 있어요.
            </p>
          </div>
          {sources.length > 0 && (
            <button
              type="button"
              className="btn ghost sm danger"
              onClick={() => {
                clearSources();
                setCustomTitle('');
                setStatusMsg(null);
                setErrorMsg(null);
              }}
            >
              <Icon name="trash" size={16} />
              목록 모두 비우기
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          hidden
          multiple
          accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.json"
          onChange={e => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void ingestFiles(list);
          }}
        />
        <input
          ref={el => {
            folderInputRef.current = el;
            if (el) {
              el.setAttribute('webkitdirectory', '');
              el.setAttribute('directory', '');
            }
          }}
          type="file"
          hidden
          multiple
          onChange={e => {
            const list = e.target.files
              ? Array.from(e.target.files).filter(f => /\.(csv|tsv|txt|xlsx|xlsm|xls|ods|json)$/i.test(f.name) && !f.name.startsWith('~$'))
              : [];
            e.target.value = '';
            void ingestFiles(list);
          }}
        />

        <div
          className={`dropzone ${dragActive ? 'drag' : ''}`}
          onDragOver={e => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={e => void onDrop(e)}
        >
          <Icon name="upload" size={30} />
          <strong>
            {loading
              ? '파일을 읽고 있어요…'
              : '여기에 여러 파일이나 폴더를 통째로 끌어다 놓으세요'}
          </strong>
          <span>CSV, TSV, TXT, Excel(.xlsx · .xls · .ods), JSON 지원 · 여러 번 나누어 추가해도 목록에 쌓여요</span>
          <div className="drop-actions">
            <button
              type="button"
              className="btn primary sm"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="upload" size={16} />
              파일 여러 개 선택
            </button>
            <button
              type="button"
              className="btn ghost sm"
              disabled={loading}
              onClick={() => folderInputRef.current?.click()}
            >
              <Icon name="folder" size={16} />
              폴더 통째로 선택
            </button>
          </div>
        </div>

        <div className="sample-bar">
          <span className="sample-label">
            <Icon name="sparkle" size={15} />
            샘플로 바로 체험하기:
          </span>
          <div className="chips">
            {samples.map(b => (
              <button
                key={b.id}
                type="button"
                className="chip"
                title={b.description}
                onClick={() => loadSample(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        {statusMsg && (
          <div className="notice ok" style={{ marginTop: 14 }}>
            <Icon name="check" size={18} />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="notice error" style={{ marginTop: 12 }}>
            <Icon name="alert" size={18} />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {sources.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="kicker">Sources · {sources.length}</span>
              <h2>불러온 파일 · 시트 ({enabledCount}개 선택됨)</h2>
              <p className="sub">
                합칠 대상을 체크하거나 순서를 바꾸고, 제목 줄 위치가 첫 행이 아니면 각 카드에서 조정하세요.
              </p>
            </div>
          </div>

          <div className="source-list">
            {sourceTables.map(({ src, table }, idx) => {
              const isPreviewOpen = previewId === src.id;
              return (
                <div key={src.id} className={`source-card ${src.enabled ? '' : 'off'}`}>
                  <div className="source-card-top">
                    <label className="check source-title-check">
                      <input
                        type="checkbox"
                        checked={src.enabled}
                        onChange={e => updateSource(src.id, { enabled: e.target.checked })}
                      />
                      <span className="source-name" title={src.fileName}>
                        {src.fileName}
                      </span>
                      {src.sheetName && <span className="pill gold">{src.sheetName}</span>}
                    </label>

                    <div className="source-meta">
                      <span className="pill gray">
                        {table.rows.length.toLocaleString()}행 × {table.headers.length}열
                      </span>
                      <label className="inline-select">
                        <span>제목 줄</span>
                        <select
                          value={src.useFirstRowAsHeader ? String(src.headerRowIndex) : 'none'}
                          onChange={e => {
                            if (e.target.value === 'none') {
                              updateSource(src.id, { useFirstRowAsHeader: false });
                            } else {
                              updateSource(src.id, {
                                useFirstRowAsHeader: true,
                                headerRowIndex: Number(e.target.value),
                              });
                            }
                          }}
                        >
                          {Array.from(
                            { length: Math.min(8, Math.max(1, src.rawRows.length)) },
                            (_, rIdx) => (
                              <option key={rIdx} value={String(rIdx)}>
                                {rIdx + 1}행
                              </option>
                            ),
                          )}
                          <option value="none">제목 줄 없음 (컬럼_1…)</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="위로 이동"
                        disabled={idx === 0}
                        onClick={() => moveSource(src.id, -1)}
                      >
                        <Icon name="arrowUp" size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="아래로 이동"
                        disabled={idx === sources.length - 1}
                        onClick={() => moveSource(src.id, 1)}
                      >
                        <Icon name="arrowDown" size={15} />
                      </button>
                      <button
                        type="button"
                        className={`btn ghost sm ${isPreviewOpen ? 'active-chip' : ''}`}
                        onClick={() => setPreviewId(isPreviewOpen ? null : src.id)}
                      >
                        <Icon name="eye" size={15} />
                        미리보기
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm danger"
                        title="목록에서 빼기"
                        onClick={() => removeSource(src.id)}
                      >
                        <Icon name="x" size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="source-cols-strip">
                    {table.headers.slice(0, 12).map((h, hIdx) => (
                      <span key={hIdx} className="col-chip">
                        {h}
                      </span>
                    ))}
                    {table.headers.length > 12 && (
                      <span className="col-chip muted">+{table.headers.length - 12}개</span>
                    )}
                  </div>

                  {isPreviewOpen && (
                    <div className="table-wrap mini">
                      <table className="table">
                        <thead>
                          <tr>
                            {table.headers.map((h, cIdx) => (
                              <th key={cIdx}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {table.rows.slice(0, 5).map((r, rIdx) => (
                            <tr key={rIdx}>
                              {table.headers.map((_, cIdx) => (
                                <td key={cIdx}>{r[cIdx] ?? ''}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {enabledCount > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="kicker">Merge &amp; Preview</span>
              <h2>{enabledCount >= 2 ? '파일 병합 방식 정하기' : '편집할 데이터 준비'}</h2>
              <p className="sub">
                {enabledCount >= 2
                  ? '2개 이상의 파일을 어떤 방식으로 하나로 합칠지 고른 뒤, 미리보기를 확인하세요.'
                  : '파일 1개도 바로 컬럼 편집·타이틀 수정·시각화로 들어갈 수 있어요. 더 합치려면 위에서 파일을 추가하세요.'}
              </p>
            </div>
          </div>

          {enabledCount >= 2 && (
            <>
              <div className="methods">
                {modeCards.map(m => {
                  const on = mergeConfig.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`method ${on ? 'on' : ''}`}
                      onClick={() => setMergeConfig({ mode: m.id })}
                    >
                      <span className="badge">{m.badge}</span>
                      <strong>{m.title}</strong>
                      <span className="desc">{m.desc}</span>
                    </button>
                  );
                })}
              </div>

              {mergeConfig.mode === 'append' && (
                <div className="merge-subbox">
                  <div className="subbox-row">
                    <div>
                      <span className="field-label">컬럼 이름이 파일마다 조금 다를 때</span>
                      <div className="chips">
                        {(
                          [
                            ['union', '모든 컬럼 합집합 (Union)'],
                            ['intersection', '공통 컬럼만 (Intersection)'],
                            ['positional', '열 순서(1열, 2열…) 기준'],
                          ] as [AppendColumnScope, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={`chip ${mergeConfig.appendScope === id ? 'on' : ''}`}
                            onClick={() => setMergeConfig({ appendScope: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="source-col-opt">
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={mergeConfig.addSourceColumn}
                          onChange={e => setMergeConfig({ addSourceColumn: e.target.checked })}
                        />
                        <span>맨 앞에 출처 파일명 컬럼 추가</span>
                      </label>
                      {mergeConfig.addSourceColumn && (
                        <input
                          type="text"
                          className="input sm-input"
                          value={mergeConfig.sourceColumnName}
                          placeholder="출처 컬럼 이름"
                          onChange={e => setMergeConfig({ sourceColumnName: e.target.value })}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {mergeConfig.mode === 'join' && (
                <div className="merge-subbox">
                  <div className="subbox-row">
                    <div>
                      <span className="field-label">일치하지 않는 행 처리 (Join 방식)</span>
                      <div className="chips">
                        {(
                          [
                            ['left', '첫 번째 파일 기준 모두 유지 (Left)'],
                            ['outer', '양쪽 모두 유지 (Outer)'],
                            ['inner', '양쪽 공통 키만 남기기 (Inner)'],
                          ] as [JoinKind, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={`chip ${mergeConfig.joinKind === id ? 'on' : ''}`}
                            onClick={() => setMergeConfig({ joinKind: id })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="join-keys-grid">
                    {sourceTables
                      .filter(it => it.src.enabled)
                      .map(({ src, table }, idx) => (
                        <label key={src.id} className="select-wrap">
                          <span>
                            {idx === 0 ? '기준 파일 키 컬럼' : `${idx + 1}번째 파일 키 컬럼`} ·{' '}
                            <b>{src.fileName}</b>
                          </span>
                          <select
                            value={mergeConfig.joinKeys[src.id] ?? 0}
                            onChange={e =>
                              setMergeConfig({
                                joinKeys: {
                                  ...mergeConfig.joinKeys,
                                  [src.id]: Number(e.target.value),
                                },
                              })
                            }
                          >
                            {table.headers.map((h, colIdx) => (
                              <option key={colIdx} value={colIdx}>
                                {colIdx + 1}. {h}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                  </div>
                </div>
              )}
            </>
          )}

          {enabledCount === 1 && (
            <div className="merge-subbox">
              <label className="check">
                <input
                  type="checkbox"
                  checked={mergeConfig.addSourceColumn}
                  onChange={e => setMergeConfig({ addSourceColumn: e.target.checked })}
                />
                <span>맨 앞에 출처 파일명 컬럼 함께 넣기</span>
              </label>
            </div>
          )}

          <div className="title-input-row">
            <label className="field" style={{ flex: 1 }}>
              <span className="field-label">
                새 데이터셋 타이틀 (제목) <small>편집 단계에서 언제든 다시 바꿀 수 있어요</small>
              </span>
              <input
                type="text"
                className="input"
                value={customTitle}
                placeholder={mergePreview.table?.title || '예: 2026년 상반기 지점 통합 매출'}
                onChange={e => setCustomTitle(e.target.value)}
              />
            </label>
          </div>

          {mergePreview.error && (
            <div className="notice warn" style={{ marginTop: 14 }}>
              <Icon name="alert" size={18} />
              <span>{mergePreview.error}</span>
            </div>
          )}

          {mergePreview.table && (
            <>
              <div className="preview-head">
                <span className="pill green">
                  결과 미리보기: {mergePreview.table.rows.length.toLocaleString()}행 ×{' '}
                  {mergePreview.table.headers.length}컬럼
                </span>
                <small className="muted">상위 6행만 미리 보여 드려요</small>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="num">#</th>
                      {mergePreview.table.headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {mergePreview.table.rows.slice(0, 6).map((r, rIdx) => (
                      <tr key={rIdx}>
                        <td className="num muted">{rIdx + 1}</td>
                        {mergePreview.table!.headers.map((_, cIdx) => (
                          <td key={cIdx}>{r[cIdx] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                    {mergePreview.table.rows.length === 0 && (
                      <tr>
                        <td colSpan={mergePreview.table.headers.length + 1} className="center muted">
                          조건에 맞는 행이 없어요. 병합 옵션을 조정해 보세요.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="start-row">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => handleApply('visualize')}
                >
                  <Icon name="chart" size={18} />
                  바로 시각화 보기
                </button>
                <button
                  type="button"
                  className="btn primary big"
                  onClick={() => handleApply('edit')}
                >
                  <Icon name="edit" size={18} />
                  {enabledCount >= 2 ? '병합 완료 · 컬럼 편집하러 가기' : '이 파일 편집하러 가기'}
                  <Icon name="forward" size={18} />
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
