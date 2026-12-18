import type { ColumnProfile, ColumnType, DataTable, SourceItem } from '../types';

/** 파일 경로에서 확장자와 디렉터리 경로를 떼어 기본 타이틀로 쓴다. */
export function baseTitleFromFileName(fileName: string, sheetName?: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? fileName;
  const stem = leaf.replace(/\.[^.]+$/, '') || '데이터';
  return sheetName ? `${stem} (${sheetName})` : stem;
}

/** 빈 헤더를 채우고 중복되는 컬럼 이름 뒤에 (2), (3)을 붙여 고유하게 만든다. */
export function ensureUniqueHeaders(headers: string[], fallbackPrefix = '컬럼'): string[] {
  const used = new Map<string, number>();
  return headers.map((raw, i) => {
    const base = raw.trim() || `${fallbackPrefix}_${i + 1}`;
    const count = used.get(base) ?? 0;
    if (count === 0) {
      used.set(base, 1);
      return base;
    }
    let nextN = count + 1;
    let candidate = `${base} (${nextN})`;
    while (used.has(candidate)) {
      nextN += 1;
      candidate = `${base} (${nextN})`;
    }
    used.set(base, nextN);
    used.set(candidate, 1);
    return candidate;
  });
}

export function isBlankRow(row: readonly string[]): boolean {
  return row.every(cell => cell.trim() === '');
}

/** SourceItem의 원시 행 배열에서 헤더 위치 설정을 적용해 정규화된 DataTable을 만든다. */
export function materializeSourceTable(src: SourceItem): DataTable {
  const title = baseTitleFromFileName(src.fileName, src.sheetName);
  if (src.rawRows.length === 0) {
    return { title, headers: [], rows: [] };
  }

  const startIdx = Math.max(0, Math.min(src.headerRowIndex, src.rawRows.length - 1));
  const slice = src.rawRows.slice(startIdx);
  if (slice.length === 0) {
    return { title, headers: [], rows: [] };
  }

  const rawHeaderRow = src.useFirstRowAsHeader ? slice[0] : [];
  const rawDataRows = src.useFirstRowAsHeader ? slice.slice(1) : slice;

  // 뒤쪽의 완전히 빈 행 제거
  const trimmedRows = [...rawDataRows];
  while (trimmedRows.length > 0 && isBlankRow(trimmedRows[trimmedRows.length - 1])) {
    trimmedRows.pop();
  }

  let width = rawHeaderRow.length;
  for (const r of trimmedRows) {
    if (r.length > width) width = r.length;
  }
  if (width === 0) {
    return { title, headers: [], rows: [] };
  }

  const paddedHeader = Array.from({ length: width }, (_, i) => rawHeaderRow[i] ?? '');
  const headers = ensureUniqueHeaders(
    src.useFirstRowAsHeader ? paddedHeader : Array.from({ length: width }, (_, i) => `컬럼_${i + 1}`),
  );

  const rows = trimmedRows.map(r => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
  return { title, headers, rows };
}

/**
 * 쉼표·통화기호·퍼센트·부호를 포함한 숫자 문자열만 엄격하게 숫자로 변환한다.
 * 전화번호(010-1234-5678), 날짜(2026-05-12), 코드(A-101) 등은 null을 반환한다.
 */
export function parseNumericValue(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;

  let sign = 1;
  if (s.startsWith('+') || s.startsWith('-')) {
    if (s.startsWith('-')) sign = -1;
    s = s.slice(1).trim();
  }

  if (/^[$₩€¥]/.test(s)) {
    s = s.slice(1).trim();
    if (s.startsWith('+') || s.startsWith('-')) {
      if (s.startsWith('-')) sign *= -1;
      s = s.slice(1).trim();
    }
  }

  if (s.endsWith('%')) {
    s = s.slice(0, -1).trim();
  }

  if (!s) return null;
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)) {
    return null;
  }

  const num = sign * Number(s.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

export function isDateLike(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  return /^\d{4}[-/.](?:0?[1-9]|1[0-2])(?:[-/.](?:0?[1-9]|[12]\d|3[01]))?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(s);
}

/** 컬럼의 비어 있지 않은 샘플(최대 200개)을 검사해 숫자/날짜/문자 타입을 판별한다. */
export function detectColumnType(rows: readonly string[][], colIdx: number): ColumnType {
  const samples: string[] = [];
  for (let i = 0; i < rows.length && samples.length < 200; i++) {
    const val = (rows[i][colIdx] ?? '').trim();
    if (val) samples.push(val);
  }
  if (samples.length === 0) return 'text';

  let numericHits = 0;
  let dateHits = 0;
  for (const val of samples) {
    if (parseNumericValue(val) !== null) numericHits += 1;
    else if (isDateLike(val)) dateHits += 1;
  }

  if (numericHits / samples.length >= 0.8) return 'number';
  if (dateHits / samples.length >= 0.8) return 'date';
  return 'text';
}

export function computeMedian(sortedNums: readonly number[]): number {
  const n = sortedNums.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sortedNums[mid] : (sortedNums[mid - 1] + sortedNums[mid]) / 2;
}

/** 테이블의 모든 컬럼에 대한 프로파일(타입, 결측치, 고유값, 기초 통계)을 계산한다. */
export function profileColumns(table: DataTable): ColumnProfile[] {
  return table.headers.map((name, index) => {
    const type = detectColumnType(table.rows, index);
    let nonEmptyCount = 0;
    let emptyCount = 0;
    const unique = new Set<string>();
    const nums: number[] = [];

    for (const row of table.rows) {
      const val = (row[index] ?? '').trim();
      if (!val) {
        emptyCount += 1;
        continue;
      }
      nonEmptyCount += 1;
      unique.add(val);
      if (type === 'number') {
        const parsed = parseNumericValue(val);
        if (parsed !== null) nums.push(parsed);
      }
    }

    const base: ColumnProfile = {
      index,
      name,
      type,
      nonEmptyCount,
      emptyCount,
      uniqueCount: unique.size,
    };

    if (type === 'number' && nums.length > 0) {
      nums.sort((a, b) => a - b);
      const sum = nums.reduce((acc, v) => acc + v, 0);
      base.min = nums[0];
      base.max = nums[nums.length - 1];
      base.sum = sum;
      base.mean = sum / nums.length;
      base.median = computeMedian(nums);
    }

    return base;
  });
}
