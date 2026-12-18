import { useEffect, useMemo, useState } from 'react';
import { useDataStore } from '../store';
import {
  buildCsvString,
  buildJsonString,
  buildTsvString,
  buildXlsxBlob,
  downloadBlob,
  sanitizeFileName,
} from '../lib/io';
import { profileColumns } from '../lib/parse';
import {
  addCalculatedColumn,
  addConcatColumn,
  addConstantOrSeqColumn,
  addEmptyRow,
  cleanColumnValues,
  deduplicateRows,
  deleteColumns,
  deleteRow,
  duplicateColumn,
  filterRows,
  keepColumns,
  moveColumn,
  renameColumns,
  setTableTitle,
  sortRows,
  splitColumn,
  trimAllColumns,
  updateCell,
  type ArithmeticOp,
  type CleanColumnAction,
  type FilterOp,
} from '../lib/transform';
import { Icon } from './Icon';

type EditorTab = 'columns' | 'create' | 'clean' | 'rows';
type CreateKind = 'calc' | 'concat' | 'split' | 'seq';
type CleanKind = 'replace' | 'fillEmpty' | 'stripNumberFormat' | 'trim' | 'affix' | 'round' | 'case';

const PAGE_SIZE = 100;
const TYPE_LABELS = { number: '숫자', date: '날짜', text: '문자' } as const;

export function TableEditor() {
  const {
    table,
    past,
    future,
    baseMergedTable,
    applyTableTransform,
    undo,
    redo,
    resetToMerged,
    setStep,
  } = useDataStore();

  const [tab, setTab] = useState<EditorTab>('columns');
  const [selectedCol, setSelectedCol] = useState(0);
  const [titleDraft, setTitleDraft] = useState(table?.title ?? '');
  const [headerDrafts, setHeaderDrafts] = useState<string[]>(table?.headers ?? []);
  const [checkedCols, setCheckedCols] = useState<Set<number>>(new Set());

  // 새 컬럼 만들기 상태
  const [createKind, setCreateKind] = useState<CreateKind>('calc');
  const [newColName, setNewColName] = useState('매출액');
  const [calcLeft, setCalcLeft] = useState(0);
  const [calcOp, setCalcOp] = useState<ArithmeticOp>('*');
  const [calcRightMode, setCalcRightMode] = useState<'col' | 'const'>('col');
  const [calcRightCol, setCalcRightCol] = useState(1);
  const [calcRightConst, setCalcRightConst] = useState('1');
  const [calcDecimals, setCalcDecimals] = useState(2);

  const [concatCols, setConcatCols] = useState<number[]>([]);
  const [concatSep, setConcatSep] = useState(' - ');
  const [concatSkipEmpty, setConcatSkipEmpty] = useState(true);

  const [splitDelim, setSplitDelim] = useState('-');
  const [splitRemoveOrig, setSplitRemoveOrig] = useState(false);

  const [seqKind, setSeqKind] = useState<'seq' | 'const'>('seq');
  const [seqStartOrVal, setSeqStartOrVal] = useState('1');
  const [seqPos, setSeqPos] = useState<'start' | 'end'>('start');

  // 값 다듬기 상태
  const [cleanKind, setCleanKind] = useState<CleanKind>('replace');
  const [findStr, setFindStr] = useState('');
  const [replaceStr, setReplaceStr] = useState('');
  const [replaceExact, setReplaceExact] = useState(false);
  const [fillStrategy, setFillStrategy] = useState<'value' | 'zero' | 'mean' | 'median' | 'ffill'>('zero');
  const [fillVal, setFillVal] = useState('');
  const [affixPrefix, setAffixPrefix] = useState('');
  const [affixSuffix, setAffixSuffix] = useState('');
  const [affixSkipEmpty, setAffixSkipEmpty] = useState(true);
  const [roundDecimals, setRoundDecimals] = useState(0);
  const [caseMode, setCaseMode] = useState<'upper' | 'lower'>('upper');

  // 행 정렬·필터·중복 제거 상태
  const [filterOp, setFilterOp] = useState<FilterOp>('contains');
  const [filterVal, setFilterVal] = useState('');
  const [dedupCols, setDedupCols] = useState<number[]>([]);

  // 표 그리드 & 인라인 편집 상태
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(0);
  const [editingCell, setEditingCell] = useState<{ row: number; col: number; val: string } | null>(null);

  // 저장 옵션
  const [exportFileName, setExportFileName] = useState('');
  const [exportSheetName, setExportSheetName] = useState('편집결과');
  const [includeTitleRow, setIncludeTitleRow] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const profiles = useMemo(() => (table ? profileColumns(table) : []), [table]);

  // 테이블이 바뀔 때 로컬 draft와 선택 인덱스를 안전하게 동기화한다.
  useEffect(() => {
    if (!table) return;
    setTitleDraft(table.title);
    setHeaderDrafts(table.headers);
    setSelectedCol(c => Math.min(c, Math.max(0, table.headers.length - 1)));
    setCalcLeft(c => Math.min(c, Math.max(0, table.headers.length - 1)));
    setCalcRightCol(c => Math.min(c, Math.max(0, table.headers.length - 1)));
    setCheckedCols(new Set(table.headers.map((_, i) => i)));
    setEditingCell(null);
  }, [table]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast(cur => (cur === msg ? null : cur));
    }, 2600);
  }

  const filteredRowEntries = useMemo(() => {
    if (!table) return [];
    const q = searchQuery.trim().toLowerCase();
    const list: { row: string[]; originalIdx: number }[] = [];
    for (let i = 0; i < table.rows.length; i++) {
      const r = table.rows[i];
      if (!q || r.some(cell => cell.toLowerCase().includes(q))) {
        list.push({ row: r, originalIdx: i });
      }
    }
    return list;
  }, [table, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRowEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filteredRowEntries.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (!table) {
    return (
      <section className="panel empty">
        <span className="empty-icon">
          <Icon name="table" size={28} />
        </span>
        <h2>아직 편집할 데이터가 없어요</h2>
        <p className="sub">먼저 1단계에서 폴더나 CSV·엑셀·JSON 파일을 불러와 주세요.</p>
        <button type="button" className="btn primary" onClick={() => setStep('import')}>
          <Icon name="upload" size={18} />
          파일 불러오기로 가기
        </button>
      </section>
    );
  }

  const currentTable = table;
  const safeCol = Math.max(0, Math.min(selectedCol, currentTable.headers.length - 1));
  const titleDirty = titleDraft !== currentTable.title;
  const headersDirty = headerDrafts.some((h, i) => h !== currentTable.headers[i]);

  function commitTitle() {
    if (!titleDirty) return;
    const nextTitle = titleDraft.trim() || '이름 없는 데이터';
    setTitleDraft(nextTitle);
    applyTableTransform(setTableTitle(currentTable, nextTitle));
    notify('데이터 타이틀을 수정했어요.');
  }

  function commitHeaders() {
    if (!headersDirty) return;
    applyTableTransform(renameColumns(currentTable, headerDrafts));
    notify('컬럼 이름을 적용했어요.');
  }

  function getCommittedTable() {
    let t = currentTable;
    if (titleDirty && titleDraft.trim()) {
      t = setTableTitle(t, titleDraft.trim());
    }
    if (headersDirty) {
      t = renameColumns(t, headerDrafts);
    }
    return t;
  }

  function handleCreateColumn() {
    if (createKind === 'calc') {
      applyTableTransform(
        addCalculatedColumn(currentTable, {
          name: newColName,
          leftCol: calcLeft,
          op: calcOp,
          rightMode: calcRightMode,
          rightCol: calcRightCol,
          rightConst: Number(calcRightConst) || 0,
          decimals: calcDecimals,
        }),
      );
      notify(`계산 컬럼 "${newColName || '계산컬럼'}"을 추가했어요.`);
    } else if (createKind === 'concat') {
      if (concatCols.length === 0) {
        notify('합칠 컬럼을 하나 이상 선택해 주세요.');
        return;
      }
      applyTableTransform(
        addConcatColumn(currentTable, {
          name: newColName || '합친컬럼',
          colIndices: concatCols,
          separator: concatSep,
          skipEmpty: concatSkipEmpty,
        }),
      );
      notify(`"${newColName || '합친컬럼'}" 컬럼을 만들었어요.`);
    } else if (createKind === 'split') {
      if (!splitDelim) {
        notify('나눌 기준 글자(구분자)를 입력해 주세요.');
        return;
      }
      applyTableTransform(
        splitColumn(currentTable, {
          colIdx: safeCol,
          delimiter: splitDelim,
          baseName: newColName || currentTable.headers[safeCol],
          removeOriginal: splitRemoveOrig,
        }),
      );
      notify(`"${currentTable.headers[safeCol]}" 컬럼을 쪼갰어요.`);
    } else {
      applyTableTransform(
        addConstantOrSeqColumn(currentTable, {
          name: newColName || (seqKind === 'seq' ? '순번' : '구분'),
          kind: seqKind,
          startAt: Number(seqStartOrVal) || 1,
          value: seqStartOrVal,
          position: seqPos,
        }),
      );
      notify('새 컬럼을 추가했어요.');
    }
  }

  function handleCleanColumn() {
    let action: CleanColumnAction;
    if (cleanKind === 'replace') {
      action = { kind: 'replace', find: findStr, replaceWith: replaceStr, exact: replaceExact };
    } else if (cleanKind === 'fillEmpty') {
      action = { kind: 'fillEmpty', strategy: fillStrategy, value: fillVal };
    } else if (cleanKind === 'stripNumberFormat') {
      action = { kind: 'stripNumberFormat' };
    } else if (cleanKind === 'trim') {
      action = { kind: 'trim' };
    } else if (cleanKind === 'affix') {
      action = { kind: 'affix', prefix: affixPrefix, suffix: affixSuffix, skipEmpty: affixSkipEmpty };
    } else if (cleanKind === 'round') {
      action = { kind: 'round', decimals: roundDecimals };
    } else {
      action = { kind: 'case', mode: caseMode };
    }

    applyTableTransform(cleanColumnValues(currentTable, safeCol, action));
    notify(`"${currentTable.headers[safeCol]}" 컬럼 값을 다듬었어요.`);
  }

  async function handleExport(kind: 'csv' | 'xlsx' | 'json' | 'copy') {
    const t = getCommittedTable();
    if (t !== currentTable) applyTableTransform(t);

    const baseName = sanitizeFileName(exportFileName || t.title, '데이터');
    if (kind === 'csv') {
      downloadBlob(`${baseName}.csv`, buildCsvString(t, includeTitleRow), 'text/csv;charset=utf-8');
      notify(`${baseName}.csv 파일을 저장했어요.`);
    } else if (kind === 'xlsx') {
      const blob = await buildXlsxBlob(t, exportSheetName || t.title, includeTitleRow);
      downloadBlob(`${baseName}.xlsx`, blob);
      notify(`${baseName}.xlsx 엑셀 파일을 저장했어요.`);
    } else if (kind === 'json') {
      downloadBlob(`${baseName}.json`, buildJsonString(t), 'application/json;charset=utf-8');
      notify(`${baseName}.json 파일을 저장했어요.`);
    } else {
      try {
        await navigator.clipboard.writeText(buildTsvString(t));
        notify('표 전체를 클립보드에 복사했어요. 엑셀에 Ctrl+V로 붙여 넣으세요.');
      } catch {
        notify('클립보드 복사를 허용해 주세요.');
      }
    }
  }

  const effectiveFileName = sanitizeFileName(exportFileName || titleDraft || currentTable.title, '데이터');

  return (
    <div className="stack">
      {/* 상단 타이틀 & 히스토리 바 */}
      <section className="panel compact-panel">
        <div className="editor-top">
          <div className="title-edit-box">
            <label className="field-label" htmlFor="dataset-title-input">
              데이터 타이틀 (파일 제목)
            </label>
            <div className="input-row">
              <input
                id="dataset-title-input"
                type="text"
                className="input title-input"
                value={titleDraft}
                onChange={e => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    commitTitle();
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
              {titleDirty && (
                <button type="button" className="btn primary sm" onClick={commitTitle}>
                  제목 적용
                </button>
              )}
            </div>
          </div>

          <div className="editor-meta-actions">
            <span className="pill green">
              {currentTable.rows.length.toLocaleString()}행 × {currentTable.headers.length}컬럼
            </span>
            <button
              type="button"
              className="btn ghost sm"
              disabled={past.length === 0}
              onClick={undo}
              title="방금 전 작업 되돌리기"
            >
              <Icon name="undo" size={15} />
              실행 취소 {past.length > 0 ? `(${past.length})` : ''}
            </button>
            <button
              type="button"
              className="btn ghost sm"
              disabled={future.length === 0}
              onClick={redo}
              title="되돌린 작업 다시 실행"
            >
              <Icon name="redo" size={15} />
              다시 실행
            </button>
            {baseMergedTable && (
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => {
                  resetToMerged();
                  notify('병합 직후 초기 상태로 되돌렸어요.');
                }}
              >
                <Icon name="refresh" size={15} />
                초기화
              </button>
            )}
          </div>
        </div>

        {toast && (
          <div className="notice ok" style={{ marginTop: 12 }}>
            <Icon name="check" size={17} />
            <span>{toast}</span>
          </div>
        )}
      </section>

      {/* 컬럼 편집 작업대 */}
      <section className="panel">
        <div className="segmented" role="tablist" aria-label="편집 기능">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'columns'}
            className={tab === 'columns' ? 'on' : ''}
            onClick={() => setTab('columns')}
          >
            <Icon name="layers" size={17} />
            컬럼 타이틀 · 순서 · 선택
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={tab === 'create' ? 'on' : ''}
            onClick={() => setTab('create')}
          >
            <Icon name="plus" size={17} />
            새 컬럼 만들기
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'clean'}
            className={tab === 'clean' ? 'on' : ''}
            onClick={() => setTab('clean')}
          >
            <Icon name="sliders" size={17} />
            컬럼 값 일괄 다듬기
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rows'}
            className={tab === 'rows' ? 'on' : ''}
            onClick={() => setTab('rows')}
          >
            <Icon name="filter" size={17} />
            행 정렬 · 필터 · 중복 제거
          </button>
        </div>

        {tab === 'columns' && (
          <div className="workbench-body">
            <div className="workbench-toolbar">
              <div className="chips">
                <button
                  type="button"
                  className="chip"
                  onClick={() => setCheckedCols(new Set(currentTable.headers.map((_, i) => i)))}
                >
                  전체 선택
                </button>
                <button type="button" className="chip" onClick={() => setCheckedCols(new Set())}>
                  선택 해제
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={checkedCols.size === 0 || checkedCols.size === currentTable.headers.length}
                  onClick={() => {
                    const keep = currentTable.headers.map((_, i) => i).filter(i => checkedCols.has(i));
                    applyTableTransform(keepColumns(currentTable, keep));
                    notify(`${keep.length}개 컬럼만 남겼어요.`);
                  }}
                >
                  선택한 컬럼만 남기기 ({checkedCols.size})
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    applyTableTransform(trimAllColumns(currentTable));
                    notify('모든 셀의 앞뒤 여백과 중복 공백을 정리했어요.');
                  }}
                >
                  <Icon name="sparkle" size={15} />
                  전체 공백 정리
                </button>
              </div>
              {headersDirty && (
                <button type="button" className="btn primary sm" onClick={commitHeaders}>
                  <Icon name="check" size={15} />
                  수정한 컬럼 이름 모두 적용
                </button>
              )}
            </div>

            <div className="col-cards">
              {currentTable.headers.map((h, i) => {
                const prof = profiles[i];
                const isSel = safeCol === i;
                return (
                  <div
                    key={`${i}-${h}`}
                    className={`col-card ${isSel ? 'selected' : ''}`}
                    onClick={() => setSelectedCol(i)}
                  >
                    <div className="col-card-head">
                      <label className="check" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checkedCols.has(i)}
                          onChange={e => {
                            const next = new Set(checkedCols);
                            if (e.target.checked) next.add(i);
                            else next.delete(i);
                            setCheckedCols(next);
                          }}
                        />
                        <span className="col-no">#{i + 1}</span>
                      </label>
                      <span className={`type-pill ${prof?.type ?? 'text'}`}>
                        {TYPE_LABELS[prof?.type ?? 'text']}
                      </span>
                    </div>

                    <input
                      type="text"
                      className="input col-name-input"
                      value={headerDrafts[i] ?? h}
                      aria-label={`${i + 1}번 컬럼 이름`}
                      onClick={e => e.stopPropagation()}
                      onChange={e => {
                        const next = [...headerDrafts];
                        next[i] = e.target.value;
                        setHeaderDrafts(next);
                      }}
                      onBlur={commitHeaders}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          commitHeaders();
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                    />

                    <div className="col-card-stats">
                      <span>고유 {prof?.uniqueCount ?? 0}</span>
                      {prof && prof.emptyCount > 0 && (
                        <span className="warn-txt">빈칸 {prof.emptyCount}</span>
                      )}
                      {prof?.type === 'number' && prof.mean !== undefined && (
                        <span>평균 {prof.mean.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}</span>
                      )}
                    </div>

                    <div className="col-card-actions" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="왼쪽으로 이동"
                        disabled={i === 0}
                        onClick={() => {
                          applyTableTransform(moveColumn(currentTable, i, i - 1));
                          setSelectedCol(i - 1);
                        }}
                      >
                        <Icon name="arrowLeft" size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="오른쪽으로 이동"
                        disabled={i === currentTable.headers.length - 1}
                        onClick={() => {
                          applyTableTransform(moveColumn(currentTable, i, i + 1));
                          setSelectedCol(i + 1);
                        }}
                      >
                        <Icon name="arrowRight" size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="컬럼 복제"
                        onClick={() => {
                          applyTableTransform(duplicateColumn(currentTable, i));
                          notify(`"${h}" 컬럼을 복제했어요.`);
                        }}
                      >
                        <Icon name="copy" size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm danger"
                        title="컬럼 삭제"
                        disabled={currentTable.headers.length <= 1}
                        onClick={() => {
                          applyTableTransform(deleteColumns(currentTable, [i]));
                          notify(`"${h}" 컬럼을 삭제했어요.`);
                        }}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'create' && (
          <div className="workbench-body">
            <div className="chips" style={{ marginBottom: 14 }}>
              {(
                [
                  ['calc', '사칙연산 계산식 (A × B 등)'],
                  ['concat', '여러 컬럼 합치기'],
                  ['split', '컬럼 쪼개기 (구분자)'],
                  ['seq', '일련번호 · 고정값 컬럼'],
                ] as [CreateKind, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`chip ${createKind === id ? 'on' : ''}`}
                  onClick={() => {
                    setCreateKind(id);
                    if (id === 'calc') setNewColName('계산결과');
                    else if (id === 'concat') setNewColName('통합컬럼');
                    else if (id === 'split') setNewColName(currentTable.headers[safeCol]);
                    else setNewColName('순번');
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {createKind === 'calc' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>새 컬럼 이름</span>
                  <input
                    type="text"
                    className="input"
                    value={newColName}
                    onChange={e => setNewColName(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>왼쪽 값 (컬럼)</span>
                  <select value={calcLeft} onChange={e => setCalcLeft(Number(e.target.value))}>
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>연산</span>
                  <select value={calcOp} onChange={e => setCalcOp(e.target.value as ArithmeticOp)}>
                    <option value="+">+ 더하기</option>
                    <option value="-">− 빼기</option>
                    <option value="*">× 곱하기</option>
                    <option value="/">÷ 나누기</option>
                    <option value="pct">% 비율 (왼쪽÷오른쪽×100)</option>
                  </select>
                </label>
                <label className="select-wrap">
                  <span>오른쪽 대상</span>
                  <select
                    value={calcRightMode}
                    onChange={e => setCalcRightMode(e.target.value as 'col' | 'const')}
                  >
                    <option value="col">다른 컬럼</option>
                    <option value="const">고정 숫자 직접 입력</option>
                  </select>
                </label>
                {calcRightMode === 'col' ? (
                  <label className="select-wrap">
                    <span>오른쪽 컬럼</span>
                    <select
                      value={calcRightCol}
                      onChange={e => setCalcRightCol(Number(e.target.value))}
                    >
                      {currentTable.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="select-wrap">
                    <span>고정 숫자</span>
                    <input
                      type="number"
                      className="input"
                      value={calcRightConst}
                      onChange={e => setCalcRightConst(e.target.value)}
                    />
                  </label>
                )}
                <label className="select-wrap">
                  <span>소수점 자리</span>
                  <select
                    value={calcDecimals}
                    onChange={e => setCalcDecimals(Number(e.target.value))}
                  >
                    <option value={0}>정수 (0자리)</option>
                    <option value={1}>소수 1자리</option>
                    <option value={2}>소수 2자리</option>
                    <option value={4}>소수 4자리</option>
                  </select>
                </label>
              </div>
            )}

            {createKind === 'concat' && (
              <div className="stack-sm">
                <div className="op-grid">
                  <label className="select-wrap">
                    <span>새 컬럼 이름</span>
                    <input
                      type="text"
                      className="input"
                      value={newColName}
                      onChange={e => setNewColName(e.target.value)}
                    />
                  </label>
                  <label className="select-wrap">
                    <span>연결 구분자 (예: 공백, -, /)</span>
                    <input
                      type="text"
                      className="input"
                      value={concatSep}
                      onChange={e => setConcatSep(e.target.value)}
                    />
                  </label>
                  <div className="select-wrap" style={{ justifyContent: 'flex-end' }}>
                    <label className="check" style={{ height: 44 }}>
                      <input
                        type="checkbox"
                        checked={concatSkipEmpty}
                        onChange={e => setConcatSkipEmpty(e.target.checked)}
                      />
                      <span>빈 셀 건너뛰기</span>
                    </label>
                  </div>
                </div>
                <div>
                  <span className="field-label">합칠 컬럼 선택 (클릭한 순서대로 이어집니다)</span>
                  <div className="chips">
                    {currentTable.headers.map((h, i) => {
                      const order = concatCols.indexOf(i);
                      return (
                        <button
                          key={i}
                          type="button"
                          className={`chip ${order >= 0 ? 'on' : ''}`}
                          onClick={() =>
                            setConcatCols(prev =>
                              prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i],
                            )
                          }
                        >
                          {order >= 0 ? `${order + 1}. ` : ''}
                          {h}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {createKind === 'split' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>쪼갤 대상 컬럼</span>
                  <select value={safeCol} onChange={e => setSelectedCol(Number(e.target.value))}>
                    {currentTable.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select-wrap">
                  <span>나눌 기준 글자 (예: - , / 공백)</span>
                  <input
                    type="text"
                    className="input"
                    value={splitDelim}
                    onChange={e => setSplitDelim(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>새 컬럼 접두 이름</span>
                  <input
                    type="text"
                    className="input"
                    value={newColName}
                    onChange={e => setNewColName(e.target.value)}
                  />
                </label>
                <div className="select-wrap" style={{ justifyContent: 'flex-end' }}>
                  <label className="check" style={{ height: 44 }}>
                    <input
                      type="checkbox"
                      checked={splitRemoveOrig}
                      onChange={e => setSplitRemoveOrig(e.target.checked)}
                    />
                    <span>원본 컬럼 지우기</span>
                  </label>
                </div>
              </div>
            )}

            {createKind === 'seq' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>새 컬럼 이름</span>
                  <input
                    type="text"
                    className="input"
                    value={newColName}
                    onChange={e => setNewColName(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>채우기 방식</span>
                  <select
                    value={seqKind}
                    onChange={e => {
                      const next = e.target.value as 'seq' | 'const';
                      setSeqKind(next);
                      setSeqStartOrVal(next === 'seq' ? '1' : '');
                    }}
                  >
                    <option value="seq">행 일련번호 (1, 2, 3…)</option>
                    <option value="const">모든 행에 같은 고정값 넣기</option>
                  </select>
                </label>
                <label className="select-wrap">
                  <span>{seqKind === 'seq' ? '시작 번호' : '고정 값'}</span>
                  <input
                    type="text"
                    className="input"
                    value={seqStartOrVal}
                    onChange={e => setSeqStartOrVal(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>위치</span>
                  <select
                    value={seqPos}
                    onChange={e => setSeqPos(e.target.value as 'start' | 'end')}
                  >
                    <option value="start">맨 앞 열</option>
                    <option value="end">맨 뒤 열</option>
                  </select>
                </label>
              </div>
            )}

            <div className="workbench-foot">
              <button type="button" className="btn primary sm" onClick={handleCreateColumn}>
                <Icon name="plus" size={16} />
                컬럼 생성하기
              </button>
            </div>
          </div>
        )}

        {tab === 'clean' && (
          <div className="workbench-body">
            <div className="op-grid" style={{ marginBottom: 14 }}>
              <label className="select-wrap">
                <span>편집할 대상 컬럼</span>
                <select value={safeCol} onChange={e => setSelectedCol(Number(e.target.value))}>
                  {currentTable.headers.map((h, i) => (
                    <option key={i} value={i}>
                      #{i + 1}. {h} ({TYPE_LABELS[profiles[i]?.type ?? 'text']})
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-wrap">
                <span>작업 종류</span>
                <select value={cleanKind} onChange={e => setCleanKind(e.target.value as CleanKind)}>
                  <option value="replace">찾아 바꾸기</option>
                  <option value="fillEmpty">빈칸(결측치) 채우기</option>
                  <option value="stripNumberFormat">숫자 서식 정리 (₩, 쉼표, 원 제거)</option>
                  <option value="trim">앞뒤·중복 공백 다듬기</option>
                  <option value="affix">앞뒤 글자(접두사·접미사) 붙이기</option>
                  <option value="round">소수점 반올림</option>
                  <option value="case">영문 대/소문자 변환</option>
                </select>
              </label>
            </div>

            {cleanKind === 'replace' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>찾을 글자</span>
                  <input
                    type="text"
                    className="input"
                    value={findStr}
                    onChange={e => setFindStr(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>바꿀 글자</span>
                  <input
                    type="text"
                    className="input"
                    value={replaceStr}
                    onChange={e => setReplaceStr(e.target.value)}
                  />
                </label>
                <div className="select-wrap" style={{ justifyContent: 'flex-end' }}>
                  <label className="check" style={{ height: 44 }}>
                    <input
                      type="checkbox"
                      checked={replaceExact}
                      onChange={e => setReplaceExact(e.target.checked)}
                    />
                    <span>셀 전체가 같을 때만 바꾸기</span>
                  </label>
                </div>
              </div>
            )}

            {cleanKind === 'fillEmpty' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>채우는 기준</span>
                  <select
                    value={fillStrategy}
                    onChange={e =>
                      setFillStrategy(
                        e.target.value as 'value' | 'zero' | 'mean' | 'median' | 'ffill',
                      )
                    }
                  >
                    <option value="zero">0 으로 채우기</option>
                    <option value="mean">컬럼 평균값으로 채우기</option>
                    <option value="median">컬럼 중앙값으로 채우기</option>
                    <option value="ffill">바로 윗행의 값 이어받기</option>
                    <option value="value">직접 입력한 값으로 채우기</option>
                  </select>
                </label>
                {fillStrategy === 'value' && (
                  <label className="select-wrap">
                    <span>채울 값</span>
                    <input
                      type="text"
                      className="input"
                      value={fillVal}
                      onChange={e => setFillVal(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}

            {cleanKind === 'affix' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>앞에 붙일 글자 (접두사)</span>
                  <input
                    type="text"
                    className="input"
                    value={affixPrefix}
                    onChange={e => setAffixPrefix(e.target.value)}
                  />
                </label>
                <label className="select-wrap">
                  <span>뒤에 붙일 글자 (접미사)</span>
                  <input
                    type="text"
                    className="input"
                    value={affixSuffix}
                    onChange={e => setAffixSuffix(e.target.value)}
                  />
                </label>
                <div className="select-wrap" style={{ justifyContent: 'flex-end' }}>
                  <label className="check" style={{ height: 44 }}>
                    <input
                      type="checkbox"
                      checked={affixSkipEmpty}
                      onChange={e => setAffixSkipEmpty(e.target.checked)}
                    />
                    <span>빈칸에는 붙이지 않기</span>
                  </label>
                </div>
              </div>
            )}

            {cleanKind === 'round' && (
              <div className="op-grid">
                <label className="select-wrap">
                  <span>소수점 자리수</span>
                  <select
                    value={roundDecimals}
                    onChange={e => setRoundDecimals(Number(e.target.value))}
                  >
                    <option value={0}>정수로 반올림</option>
                    <option value={1}>소수 1자리</option>
                    <option value={2}>소수 2자리</option>
                    <option value={3}>소수 3자리</option>
                  </select>
                </label>
              </div>
            )}

            {cleanKind === 'case' && (
              <div className="chips">
                <button
                  type="button"
                  className={`chip ${caseMode === 'upper' ? 'on' : ''}`}
                  onClick={() => setCaseMode('upper')}
                >
                  모두 대문자로 (ABC)
                </button>
                <button
                  type="button"
                  className={`chip ${caseMode === 'lower' ? 'on' : ''}`}
                  onClick={() => setCaseMode('lower')}
                >
                  모두 소문자로 (abc)
                </button>
              </div>
            )}

            <div className="workbench-foot">
              <button type="button" className="btn primary sm" onClick={handleCleanColumn}>
                <Icon name="check" size={16} />
                "{currentTable.headers[safeCol]}" 컬럼에 적용
              </button>
            </div>
          </div>
        )}

        {tab === 'rows' && (
          <div className="workbench-body stack-sm">
            <div className="row-op-box">
              <strong>정렬하기</strong>
              <div className="op-inline">
                <select
                  className="select-inline"
                  value={safeCol}
                  onChange={e => setSelectedCol(Number(e.target.value))}
                >
                  {currentTable.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    applyTableTransform(sortRows(currentTable, safeCol, 'asc'));
                    notify(`"${currentTable.headers[safeCol]}" 기준 오름차순 정렬했어요.`);
                  }}
                >
                  오름차순 ↑
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    applyTableTransform(sortRows(currentTable, safeCol, 'desc'));
                    notify(`"${currentTable.headers[safeCol]}" 기준 내림차순 정렬했어요.`);
                  }}
                >
                  내림차순 ↓
                </button>
              </div>
            </div>

            <div className="row-op-box">
              <strong>조건으로 행 걸러내기</strong>
              <div className="op-inline">
                <select
                  className="select-inline"
                  value={safeCol}
                  onChange={e => setSelectedCol(Number(e.target.value))}
                >
                  {currentTable.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
                <select
                  className="select-inline"
                  value={filterOp}
                  onChange={e => setFilterOp(e.target.value as FilterOp)}
                >
                  <option value="contains">포함</option>
                  <option value="equals">같음 (=)</option>
                  <option value="notEquals">다름 (≠)</option>
                  <option value="gte">이상 (≥)</option>
                  <option value="lte">이하 (≤)</option>
                  <option value="notEmpty">비어있지 않음</option>
                  <option value="empty">비어있음</option>
                </select>
                {filterOp !== 'empty' && filterOp !== 'notEmpty' && (
                  <input
                    type="text"
                    className="input sm-input"
                    placeholder="비교 값"
                    value={filterVal}
                    onChange={e => setFilterVal(e.target.value)}
                  />
                )}
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => {
                    applyTableTransform(
                      filterRows(currentTable, {
                        colIdx: safeCol,
                        op: filterOp,
                        value: filterVal,
                      }),
                    );
                    setPage(0);
                    notify('조건에 맞는 행만 남겼어요.');
                  }}
                >
                  조건 행만 남기기
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    applyTableTransform(
                      filterRows(currentTable, {
                        colIdx: safeCol,
                        op: filterOp,
                        value: filterVal,
                        exclude: true,
                      }),
                    );
                    setPage(0);
                    notify('조건에 맞는 행을 제외했어요.');
                  }}
                >
                  조건 행 제외
                </button>
              </div>
            </div>

            <div className="row-op-box">
              <strong>중복 행 제거 (기준 컬럼 미선택 시 전체 행 비교)</strong>
              <div className="chips">
                {currentTable.headers.map((h, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`chip ${dedupCols.includes(i) ? 'on' : ''}`}
                    onClick={() =>
                      setDedupCols(prev =>
                        prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i],
                      )
                    }
                  >
                    {h}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    const before = currentTable.rows.length;
                    const next = deduplicateRows(currentTable, dedupCols);
                    applyTableTransform(next);
                    notify(`중복 ${before - next.rows.length}행을 제거했어요.`);
                  }}
                >
                  중복 제거 실행
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 데이터 미리보기 및 셀 직접 편집 테이블 */}
      <section className="panel">
        <div className="grid-toolbar">
          <div className="search-box">
            <input
              type="search"
              className="input"
              placeholder="표 안에서 빠르게 검색 (편집 데이터에는 영향 없음)…"
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="grid-actions">
            <span className="muted" style={{ fontSize: 12.5 }}>
              셀을 더블 클릭하면 값을 바로 수정할 수 있어요
            </span>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                applyTableTransform(addEmptyRow(currentTable));
                notify('맨 아래에 빈 행을 추가했어요.');
              }}
            >
              <Icon name="plus" size={15} />
              빈 행 추가
            </button>
          </div>
        </div>

        <div className="table-wrap tall">
          <table className="table editable-table">
            <thead>
              <tr>
                <th className="num row-idx-col">#</th>
                {currentTable.headers.map((h, cIdx) => {
                  const prof = profiles[cIdx];
                  return (
                    <th
                      key={cIdx}
                      className={safeCol === cIdx ? 'col-active' : ''}
                      onClick={() => setSelectedCol(cIdx)}
                      title="클릭하면 편집 대상 컬럼으로 선택됩니다"
                    >
                      <div className="th-inner">
                        <span>{h}</span>
                        <span className={`type-dot ${prof?.type ?? 'text'}`}>
                          {TYPE_LABELS[prof?.type ?? 'text']}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.map(({ row, originalIdx }) => (
                <tr key={originalIdx}>
                  <td className="num row-idx-col">
                    <span>{originalIdx + 1}</span>
                    <button
                      type="button"
                      className="row-del-btn"
                      title="이 행 삭제"
                      onClick={() => applyTableTransform(deleteRow(currentTable, originalIdx))}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </td>
                  {currentTable.headers.map((_, cIdx) => {
                    const isEditing =
                      editingCell?.row === originalIdx && editingCell.col === cIdx;
                    const cellVal = row[cIdx] ?? '';
                    return (
                      <td
                        key={cIdx}
                        className={safeCol === cIdx ? 'col-active' : ''}
                        onDoubleClick={() =>
                          setEditingCell({ row: originalIdx, col: cIdx, val: cellVal })
                        }
                      >
                        {isEditing ? (
                          <input
                            autoFocus
                            type="text"
                            className="cell-input"
                            value={editingCell.val}
                            onChange={e =>
                              setEditingCell({ ...editingCell, val: e.target.value })
                            }
                            onBlur={() => {
                              if (editingCell.val !== cellVal) {
                                applyTableTransform(
                                  updateCell(currentTable, originalIdx, cIdx, editingCell.val),
                                );
                              }
                              setEditingCell(null);
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                if (editingCell.val !== cellVal) {
                                  applyTableTransform(
                                    updateCell(currentTable, originalIdx, cIdx, editingCell.val),
                                  );
                                }
                                setEditingCell(null);
                              } else if (e.key === 'Escape') {
                                setEditingCell(null);
                              }
                            }}
                          />
                        ) : (
                          cellVal
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={currentTable.headers.length + 1} className="center muted">
                    표시할 행이 없어요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="pager">
          <span className="muted">
            {filteredRowEntries.length.toLocaleString()}행 중{' '}
            {filteredRowEntries.length === 0 ? 0 : safePage * PAGE_SIZE + 1}–
            {Math.min((safePage + 1) * PAGE_SIZE, filteredRowEntries.length)}행 ({safePage + 1} /{' '}
            {totalPages} 페이지)
          </span>
          <div className="chips">
            <button
              type="button"
              className="btn ghost sm"
              disabled={safePage === 0}
              onClick={() => setPage(p => Math.max(0, p - 1))}
            >
              이전
            </button>
            <button
              type="button"
              className="btn ghost sm"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            >
              다음
            </button>
          </div>
        </div>
      </section>

      {/* 새 파일로 저장 & 시각화로 이동 */}
      <section className="panel export-panel">
        <div className="panel-head">
          <div>
            <span className="kicker">Export &amp; Visualize</span>
            <h2>새 파일로 저장하기</h2>
            <p className="sub">
              편집한 타이틀과 컬럼 구성을 CSV, Excel(.xlsx), JSON 파일로 내려받거나 바로 다양한 차트로 그려 보세요.
            </p>
          </div>
        </div>

        <div className="op-grid" style={{ marginBottom: 16 }}>
          <label className="select-wrap">
            <span>저장할 파일 이름 (확장자 제외)</span>
            <input
              type="text"
              className="input"
              placeholder={effectiveFileName}
              value={exportFileName}
              onChange={e => setExportFileName(e.target.value)}
            />
          </label>
          <label className="select-wrap">
            <span>엑셀 시트 이름 (.xlsx용)</span>
            <input
              type="text"
              className="input"
              value={exportSheetName}
              onChange={e => setExportSheetName(e.target.value)}
            />
          </label>
          <div className="select-wrap" style={{ justifyContent: 'flex-end' }}>
            <label className="check" style={{ height: 44 }}>
              <input
                type="checkbox"
                checked={includeTitleRow}
                onChange={e => setIncludeTitleRow(e.target.checked)}
              />
              <span>CSV·엑셀 첫 줄에 데이터 타이틀 제목 행 포함</span>
            </label>
          </div>
        </div>

        <div className="start-row">
          <div className="head-actions">
            <button
              type="button"
              className="btn ghost"
              onClick={() => void handleExport('csv')}
            >
              <Icon name="download" size={17} />
              CSV로 저장 (.csv)
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => void handleExport('xlsx')}
            >
              <Icon name="download" size={17} />
              Excel로 저장 (.xlsx)
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => void handleExport('json')}
            >
              <Icon name="download" size={17} />
              JSON으로 저장 (.json)
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => void handleExport('copy')}
            >
              <Icon name="copy" size={17} />
              표 복사
            </button>
          </div>

          <button
            type="button"
            className="btn primary big"
            onClick={() => {
              const committed = getCommittedTable();
              if (committed !== currentTable) applyTableTransform(committed);
              setStep('visualize');
            }}
          >
            <Icon name="chart" size={18} />
            이 데이터로 시각화하기
            <Icon name="forward" size={18} />
          </button>
        </div>
      </section>
    </div>
  );
}
