import { describe, expect, it } from 'vitest';
import type { DataTable, MergeConfig, SourceItem } from '../types';
import {
  autoSuggestChartConfig,
  buildCategorySeries,
  buildHeatmapData,
  buildHistogramData,
  buildScatterData,
} from './charts';
import {
  buildCsvString,
  buildJsonString,
  isSupportedDataFile,
  parseCsvOrTsvToRawRows,
  parseJsonToRawRows,
} from './io';
import { mergeTables, suggestJoinKeys } from './merge';
import {
  detectColumnType,
  ensureUniqueHeaders,
  materializeSourceTable,
  parseNumericValue,
  profileColumns,
} from './parse';
import {
  addCalculatedColumn,
  addConcatColumn,
  addConstantOrSeqColumn,
  cleanColumnValues,
  deduplicateRows,
  deleteColumns,
  duplicateColumn,
  filterRows,
  keepColumns,
  moveColumn,
  renameColumns,
  setTableTitle,
  sortRows,
  splitColumn,
  updateCell,
} from './transform';

describe('parse 유틸리티', () => {
  it('parseNumericValue는 서식 있는 숫자는 파싱하고 전화번호·날짜·코드는 거른다', () => {
    expect(parseNumericValue('1,234,500')).toBe(1234500);
    expect(parseNumericValue('₩45,000')).toBe(45000);
    expect(parseNumericValue('$12.50')).toBe(12.5);
    expect(parseNumericValue('-320')).toBe(-320);
    expect(parseNumericValue('85.4%')).toBe(85.4);
    expect(parseNumericValue('010-1234-5678')).toBeNull();
    expect(parseNumericValue('2026-05-12')).toBeNull();
    expect(parseNumericValue('A-101')).toBeNull();
    expect(parseNumericValue('1,2,34')).toBeNull();
    expect(parseNumericValue('')).toBeNull();
  });

  it('ensureUniqueHeaders는 빈 이름과 중복 이름을 구분한다', () => {
    expect(ensureUniqueHeaders(['이름', '', '이름', '이름'])).toEqual([
      '이름',
      '컬럼_2',
      '이름 (2)',
      '이름 (3)',
    ]);
  });

  it('materializeSourceTable은 지정한 헤더 줄과 헤더 없음 모드를 정확히 처리한다', () => {
    const src: SourceItem = {
      id: 's1',
      fileName: 'folder/매출표.xlsx',
      sheetName: '1월',
      rawRows: [
        ['보고서 제목'],
        ['상품', '수량', '날짜'],
        ['노트북', '10', '2026-01-05'],
        ['마우스', '25', '2026-01-06'],
        ['', '', ''],
      ],
      headerRowIndex: 1,
      useFirstRowAsHeader: true,
      enabled: true,
    };

    const t1 = materializeSourceTable(src);
    expect(t1.title).toBe('매출표 (1월)');
    expect(t1.headers).toEqual(['상품', '수량', '날짜']);
    expect(t1.rows).toEqual([
      ['노트북', '10', '2026-01-05'],
      ['마우스', '25', '2026-01-06'],
    ]);

    const tNoHeader = materializeSourceTable({
      ...src,
      headerRowIndex: 2,
      useFirstRowAsHeader: false,
    });
    expect(tNoHeader.headers).toEqual(['컬럼_1', '컬럼_2', '컬럼_3']);
    expect(tNoHeader.rows).toHaveLength(2);
  });

  it('detectColumnType과 profileColumns가 숫자·날짜·문자를 구분하고 통계를 계산한다', () => {
    const table: DataTable = {
      title: '샘플',
      headers: ['항목', '매출', '일자'],
      rows: [
        ['A', '₩1,000', '2026-01-01'],
        ['B', '2,000', '2026-01-02'],
        ['C', '3,000', '2026-01-03'],
        ['D', '', '2026-01-04'],
      ],
    };
    expect(detectColumnType(table.rows, 0)).toBe('text');
    expect(detectColumnType(table.rows, 1)).toBe('number');
    expect(detectColumnType(table.rows, 2)).toBe('date');

    const profiles = profileColumns(table);
    expect(profiles[1].sum).toBe(6000);
    expect(profiles[1].mean).toBe(2000);
    expect(profiles[1].median).toBe(2000);
    expect(profiles[1].emptyCount).toBe(1);
  });
});

describe('mergeTables 파일 병합', () => {
  const s1: SourceItem = {
    id: 'a',
    fileName: '서울.csv',
    rawRows: [
      ['사번', '이름', '매출'],
      ['E1', '김철수', '100'],
      ['E2', '이영희', '200'],
    ],
    headerRowIndex: 0,
    useFirstRowAsHeader: true,
    enabled: true,
  };
  const s2: SourceItem = {
    id: 'b',
    fileName: '부산.csv',
    rawRows: [
      ['사번', '이름', '비고'],
      ['E3', '박민수', '신규'],
    ],
    headerRowIndex: 0,
    useFirstRowAsHeader: true,
    enabled: true,
  };

  const baseConfig: MergeConfig = {
    mode: 'append',
    appendScope: 'union',
    addSourceColumn: true,
    sourceColumnName: '지점',
    joinKind: 'left',
    joinKeys: { a: 0, b: 0 },
  };

  it('세로 병합(합집합/교집합/위치)과 출처 컬럼 추가가 동작한다', () => {
    const unionRes = mergeTables([s1, s2], baseConfig, '통합');
    expect(unionRes.title).toBe('통합');
    expect(unionRes.headers).toEqual(['지점', '사번', '이름', '매출', '비고']);
    expect(unionRes.rows).toEqual([
      ['서울.csv', 'E1', '김철수', '100', ''],
      ['서울.csv', 'E2', '이영희', '200', ''],
      ['부산.csv', 'E3', '박민수', '', '신규'],
    ]);

    const interRes = mergeTables([s1, s2], {
      ...baseConfig,
      appendScope: 'intersection',
      addSourceColumn: false,
    });
    expect(interRes.headers).toEqual(['사번', '이름']);
    expect(interRes.rows).toHaveLength(3);

    const posRes = mergeTables([s1, s2], {
      ...baseConfig,
      appendScope: 'positional',
      addSourceColumn: false,
    });
    expect(posRes.headers).toEqual(['사번', '이름', '매출']);
    expect(posRes.rows[2]).toEqual(['E3', '박민수', '신규']);
  });

  it('가로 Key 병합(Left / Inner / Outer)과 공통 키 추정이 동작한다', () => {
    const leftSrc: SourceItem = {
      id: 'left',
      fileName: '인사.csv',
      rawRows: [
        ['사번', '이름', '부서'],
        ['E1', '김철수', '영업'],
        ['E2', '이영희', '개발'],
      ],
      headerRowIndex: 0,
      useFirstRowAsHeader: true,
      enabled: true,
    };
    const rightSrc: SourceItem = {
      id: 'right',
      fileName: '실적.csv',
      rawRows: [
        ['직원코드', '부서', '점수'],
        ['E2', '연구', '95'],
        ['E3', '기획', '88'],
      ],
      headerRowIndex: 0,
      useFirstRowAsHeader: true,
      enabled: true,
    };

    const suggested = suggestJoinKeys([s1, s2]);
    expect(suggested).toEqual({ a: 0, b: 0 });

    const joinLeft = mergeTables([leftSrc, rightSrc], {
      ...baseConfig,
      mode: 'join',
      joinKind: 'left',
      joinKeys: { left: 0, right: 0 },
    });
    expect(joinLeft.headers).toEqual(['사번', '이름', '부서', '부서 (실적)', '점수']);
    expect(joinLeft.rows).toEqual([
      ['E1', '김철수', '영업', '', ''],
      ['E2', '이영희', '개발', '연구', '95'],
    ]);

    const joinInner = mergeTables([leftSrc, rightSrc], {
      ...baseConfig,
      mode: 'join',
      joinKind: 'inner',
      joinKeys: { left: 0, right: 0 },
    });
    expect(joinInner.rows).toEqual([['E2', '이영희', '개발', '연구', '95']]);

    const joinOuter = mergeTables([leftSrc, rightSrc], {
      ...baseConfig,
      mode: 'join',
      joinKind: 'outer',
      joinKeys: { left: 0, right: 0 },
    });
    expect(joinOuter.rows).toEqual([
      ['E1', '김철수', '영업', '', ''],
      ['E2', '이영희', '개발', '연구', '95'],
      ['E3', '', '', '기획', '88'],
    ]);
  });

  it('나란히 붙이기(sideBySide)는 길이가 다른 표도 빈칸으로 맞춰 합친다', () => {
    const res = mergeTables([s1, s2], { ...baseConfig, mode: 'sideBySide' });
    expect(res.headers).toEqual(['사번', '이름', '매출', '사번 (부산)', '이름 (부산)', '비고']);
    expect(res.rows).toEqual([
      ['E1', '김철수', '100', 'E3', '박민수', '신규'],
      ['E2', '이영희', '200', '', '', ''],
    ]);
  });
});

describe('transform 컬럼 편집 및 행 가공', () => {
  const sample: DataTable = {
    title: '원본',
    headers: ['품목-코드', '수량', '단가'],
    rows: [
      ['A-100', '2', '₩1,500'],
      ['B-200', '5', '₩2,000'],
      ['C-300', '', '₩3,000'],
      ['A-100', '2', '₩1,500'],
    ],
  };

  it('타이틀 수정, 컬럼 이름·순서·복제·선택·삭제가 동작한다', () => {
    let t = setTableTitle(sample, '수정된 리포트');
    expect(t.title).toBe('수정된 리포트');

    t = renameColumns(t, ['코드', '수량', '단가']);
    expect(t.headers).toEqual(['코드', '수량', '단가']);

    t = moveColumn(t, 2, 0);
    expect(t.headers).toEqual(['단가', '코드', '수량']);

    t = duplicateColumn(t, 1, '코드복사');
    expect(t.headers).toEqual(['단가', '코드', '코드복사', '수량']);

    t = deleteColumns(t, [2]);
    expect(t.headers).toEqual(['단가', '코드', '수량']);

    t = keepColumns(t, [1, 2]);
    expect(t.headers).toEqual(['코드', '수량']);
  });

  it('계산식, 컬럼 합치기, 쪼개기, 일련번호가 동작한다', () => {
    const withCalc = addCalculatedColumn(sample, {
      name: '금액',
      leftCol: 1,
      op: '*',
      rightMode: 'col',
      rightCol: 2,
      decimals: 0,
    });
    expect(withCalc.headers[3]).toBe('금액');
    expect(withCalc.rows[0][3]).toBe('3000');
    expect(withCalc.rows[2][3]).toBe('');

    const withConcat = addConcatColumn(sample, {
      name: '요약',
      colIndices: [0, 1],
      separator: '/',
      skipEmpty: true,
    });
    expect(withConcat.rows[0][3]).toBe('A-100/2');
    expect(withConcat.rows[2][3]).toBe('C-300');

    const splitted = splitColumn(sample, {
      colIdx: 0,
      delimiter: '-',
      baseName: '그룹',
      removeOriginal: true,
    });
    expect(splitted.headers).toEqual(['그룹_1', '그룹_2', '수량', '단가']);
    expect(splitted.rows[0]).toEqual(['A', '100', '2', '₩1,500']);

    const withSeq = addConstantOrSeqColumn(sample, {
      name: 'No',
      kind: 'seq',
      startAt: 10,
      position: 'start',
    });
    expect(withSeq.headers[0]).toBe('No');
    expect(withSeq.rows[0][0]).toBe('10');
    expect(withSeq.rows[3][0]).toBe('13');
  });

  it('결측치 채우기, 숫자 서식 정리, 정렬, 필터, 중복 제거, 셀 수정이 동작한다', () => {
    const filledMean = cleanColumnValues(sample, 1, {
      kind: 'fillEmpty',
      strategy: 'mean',
    });
    // (2 + 5 + 2) / 3 = 3
    expect(filledMean.rows[2][1]).toBe('3');

    const stripped = cleanColumnValues(sample, 2, { kind: 'stripNumberFormat' });
    expect(stripped.rows[0][2]).toBe('1500');

    const deduped = deduplicateRows(stripped, [0]);
    expect(deduped.rows).toHaveLength(3);

    const sorted = sortRows(deduped, 2, 'desc');
    expect(sorted.rows.map(r => r[2])).toEqual(['3000', '2000', '1500']);

    const filtered = filterRows(deduped, { colIdx: 2, op: 'gte', value: '2000' });
    expect(filtered.rows).toHaveLength(2);

    const edited = updateCell(deduped, 0, 1, '99');
    expect(edited.rows[0][1]).toBe('99');
  });
});

describe('charts 집계 및 시각화 계산', () => {
  const data: DataTable = {
    title: '지점 매출',
    headers: ['지점', '품목', '수량', '매출'],
    rows: [
      ['서울', '노트북', '10', '1000'],
      ['서울', '모니터', '20', '2000'],
      ['부산', '노트북', '15', '1500'],
      ['대구', '모니터', '5', '500'],
    ],
  };

  it('범주별 합계·정렬·상위N 기타 묶기와 자동 추천이 동작한다', () => {
    const cfg = autoSuggestChartConfig(data);
    expect(cfg.xCol).toBe(0);
    expect(cfg.yCols).toEqual([2, 3]);

    const res = buildCategorySeries(data, {
      ...cfg,
      yCols: [3],
      agg: 'sum',
      sortBy: 'desc',
      topN: 2,
      groupOthers: true,
    });
    expect(res.categories).toEqual(['서울', '부산', '기타']);
    expect(res.series[0].values).toEqual([3000, 1500, 500]);
  });

  it('산점도 회귀선·상관계수(r), 히스토그램, 교차 히트맵을 계산한다', () => {
    const cfg = autoSuggestChartConfig(data);
    const scatter = buildScatterData(data, { ...cfg, xCol: 2, yCols: [3] });
    expect(scatter.points).toHaveLength(4);
    expect(scatter.regression?.r).toBeCloseTo(1, 5);

    const hist = buildHistogramData(data, 3, 4);
    expect(hist.total).toBe(4);
    expect(hist.mean).toBe(1250);
    expect(hist.median).toBe(1250);
    expect(hist.bins.reduce((s, b) => s + b.count, 0)).toBe(4);

    const heat = buildHeatmapData(data, 0, 1, 3, 'sum');
    expect(heat.rowLabels).toEqual(['서울', '부산', '대구']);
    expect(heat.colLabels).toEqual(['노트북', '모니터']);
    expect(heat.matrix[0][0]).toBe(1000);
    expect(heat.matrix[1][1]).toBeNull();
  });
});

describe('io 내보내기 및 파일 필터', () => {
  it('BOM 포함 CSV, 타이틀 행, JSON 파싱·생성, 임시파일 제외가 동작한다', () => {
    expect(isSupportedDataFile('sales.xlsx')).toBe(true);
    expect(isSupportedDataFile('~$sales.xlsx')).toBe(false);
    expect(isSupportedDataFile('.DS_Store')).toBe(false);
    expect(isSupportedDataFile('photo.png')).toBe(false);

    const table: DataTable = {
      title: '테스트 "제목"',
      headers: ['이름', '금액'],
      rows: [['홍길동, 팀장', '1000']],
    };
    const csv = buildCsvString(table, true);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('"테스트 ""제목"""');
    expect(lines[1]).toBe('이름,금액');
    expect(lines[2]).toBe('"홍길동, 팀장",1000');

    const json = buildJsonString(table);
    const roundTrip = parseJsonToRawRows(json);
    expect(roundTrip).toEqual([
      ['이름', '금액'],
      ['홍길동, 팀장', '1000'],
    ]);

    const tsv = parseCsvOrTsvToRawRows('A\tB\n1\t2', '\t');
    expect(tsv).toEqual([
      ['A', 'B'],
      ['1', '2'],
    ]);
  });
});
