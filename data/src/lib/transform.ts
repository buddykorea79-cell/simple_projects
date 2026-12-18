import type { DataTable } from '../types';
import { computeMedian, ensureUniqueHeaders, parseNumericValue } from './parse';

export function setTableTitle(table: DataTable, title: string): DataTable {
  return { ...table, title };
}

export function renameColumns(table: DataTable, newHeaders: string[]): DataTable {
  const padded = table.headers.map((old, i) => newHeaders[i] ?? old);
  return {
    ...table,
    headers: ensureUniqueHeaders(padded),
  };
}

export function moveColumn(table: DataTable, fromIdx: number, toIdx: number): DataTable {
  const n = table.headers.length;
  if (fromIdx < 0 || fromIdx >= n || toIdx < 0 || toIdx >= n || fromIdx === toIdx) {
    return table;
  }
  const order = table.headers.map((_, i) => i);
  const [moved] = order.splice(fromIdx, 1);
  order.splice(toIdx, 0, moved);

  return {
    ...table,
    headers: order.map(i => table.headers[i]),
    rows: table.rows.map(r => order.map(i => r[i] ?? '')),
  };
}

export function keepColumns(table: DataTable, keepIndices: readonly number[]): DataTable {
  const valid = keepIndices.filter(i => i >= 0 && i < table.headers.length);
  if (valid.length === 0) return table;
  return {
    ...table,
    headers: ensureUniqueHeaders(valid.map(i => table.headers[i])),
    rows: table.rows.map(r => valid.map(i => r[i] ?? '')),
  };
}

export function deleteColumns(table: DataTable, deleteIndices: readonly number[]): DataTable {
  const toDelete = new Set(deleteIndices);
  const remaining = table.headers.map((_, i) => i).filter(i => !toDelete.has(i));
  if (remaining.length === 0) return table;
  return keepColumns(table, remaining);
}

export function duplicateColumn(table: DataTable, colIdx: number, newName?: string): DataTable {
  if (colIdx < 0 || colIdx >= table.headers.length) return table;
  const insertName = newName?.trim() || `${table.headers[colIdx]}_복사`;
  const rawHeaders = [
    ...table.headers.slice(0, colIdx + 1),
    insertName,
    ...table.headers.slice(colIdx + 1),
  ];
  return {
    ...table,
    headers: ensureUniqueHeaders(rawHeaders),
    rows: table.rows.map(r => [
      ...r.slice(0, colIdx + 1),
      r[colIdx] ?? '',
      ...r.slice(colIdx + 1),
    ]),
  };
}

export type ArithmeticOp = '+' | '-' | '*' | '/' | 'pct';

export interface CalcColumnOpts {
  name: string;
  leftCol: number;
  op: ArithmeticOp;
  rightMode: 'col' | 'const';
  rightCol?: number;
  rightConst?: number;
  decimals?: number;
}

function formatNumberResult(n: number, decimals: number): string {
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** Math.max(0, Math.min(6, decimals));
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function addCalculatedColumn(table: DataTable, opts: CalcColumnOpts): DataTable {
  const colName = opts.name.trim() || '계산컬럼';
  const decimals = opts.decimals ?? 2;
  const headers = ensureUniqueHeaders([...table.headers, colName]);

  const rows = table.rows.map(r => {
    const a = parseNumericValue(r[opts.leftCol] ?? '');
    const b =
      opts.rightMode === 'col'
        ? parseNumericValue(r[opts.rightCol ?? 0] ?? '')
        : (opts.rightConst ?? 0);

    let out = '';
    if (a !== null && b !== null && Number.isFinite(b)) {
      let val: number | null = null;
      if (opts.op === '+') val = a + b;
      else if (opts.op === '-') val = a - b;
      else if (opts.op === '*') val = a * b;
      else if (opts.op === '/') val = b === 0 ? null : a / b;
      else if (opts.op === 'pct') val = b === 0 ? null : (a / b) * 100;

      if (val !== null) out = formatNumberResult(val, decimals);
    }
    return [...r, out];
  });

  return { ...table, headers, rows };
}

export function addConcatColumn(
  table: DataTable,
  opts: { name: string; colIndices: readonly number[]; separator: string; skipEmpty: boolean },
): DataTable {
  if (opts.colIndices.length === 0) return table;
  const colName = opts.name.trim() || '합친컬럼';
  const headers = ensureUniqueHeaders([...table.headers, colName]);
  const rows = table.rows.map(r => {
    const parts = opts.colIndices.map(idx => (r[idx] ?? '').trim());
    const filtered = opts.skipEmpty ? parts.filter(p => p !== '') : parts;
    return [...r, filtered.join(opts.separator)];
  });
  return { ...table, headers, rows };
}

export function splitColumn(
  table: DataTable,
  opts: {
    colIdx: number;
    delimiter: string;
    maxParts?: number;
    baseName?: string;
    removeOriginal?: boolean;
  },
): DataTable {
  if (opts.colIdx < 0 || opts.colIdx >= table.headers.length || opts.delimiter === '') {
    return table;
  }
  const splitRows = table.rows.map(r => {
    const raw = r[opts.colIdx] ?? '';
    const parts = raw.split(opts.delimiter).map(s => s.trim());
    if (opts.maxParts && opts.maxParts > 0 && parts.length > opts.maxParts) {
      const head = parts.slice(0, opts.maxParts - 1);
      const tail = parts.slice(opts.maxParts - 1).join(opts.delimiter);
      return [...head, tail];
    }
    return parts;
  });

  const partCount = Math.max(2, ...splitRows.map(p => p.length));
  const base = opts.baseName?.trim() || table.headers[opts.colIdx];
  const newNames = Array.from({ length: partCount }, (_, i) => `${base}_${i + 1}`);

  const beforeHeaders = table.headers.slice(0, opts.colIdx + (opts.removeOriginal ? 0 : 1));
  const afterHeaders = table.headers.slice(opts.colIdx + 1);
  const headers = ensureUniqueHeaders([...beforeHeaders, ...newNames, ...afterHeaders]);

  const rows = table.rows.map((r, rIdx) => {
    const parts = splitRows[rIdx];
    const padded = Array.from({ length: partCount }, (_, i) => parts[i] ?? '');
    const before = r.slice(0, opts.colIdx + (opts.removeOriginal ? 0 : 1));
    const after = r.slice(opts.colIdx + 1);
    return [...before, ...padded, ...after];
  });

  return { ...table, headers, rows };
}

export function addConstantOrSeqColumn(
  table: DataTable,
  opts: {
    name: string;
    kind: 'seq' | 'const';
    startAt?: number;
    value?: string;
    position?: 'start' | 'end';
  },
): DataTable {
  const colName = opts.name.trim() || (opts.kind === 'seq' ? '번호' : '구분');
  const start = opts.startAt ?? 1;
  const constVal = opts.value ?? '';
  const atStart = opts.position === 'start';

  const headers = ensureUniqueHeaders(
    atStart ? [colName, ...table.headers] : [...table.headers, colName],
  );
  const rows = table.rows.map((r, i) => {
    const cell = opts.kind === 'seq' ? String(start + i) : constVal;
    return atStart ? [cell, ...r] : [...r, cell];
  });

  return { ...table, headers, rows };
}

export type CleanColumnAction =
  | { kind: 'replace'; find: string; replaceWith: string; exact: boolean }
  | { kind: 'fillEmpty'; strategy: 'value' | 'zero' | 'mean' | 'median' | 'ffill'; value?: string }
  | { kind: 'trim' }
  | { kind: 'stripNumberFormat' }
  | { kind: 'affix'; prefix: string; suffix: string; skipEmpty: boolean }
  | { kind: 'case'; mode: 'upper' | 'lower' }
  | { kind: 'round'; decimals: number };

export function cleanColumnValues(
  table: DataTable,
  colIdx: number,
  action: CleanColumnAction,
): DataTable {
  if (colIdx < 0 || colIdx >= table.headers.length) return table;

  let fillComputed = '';
  if (action.kind === 'fillEmpty') {
    if (action.strategy === 'zero') {
      fillComputed = '0';
    } else if (action.strategy === 'value') {
      fillComputed = action.value ?? '';
    } else if (action.strategy === 'mean' || action.strategy === 'median') {
      const nums = table.rows
        .map(r => parseNumericValue(r[colIdx] ?? ''))
        .filter((n): n is number => n !== null);
      if (nums.length > 0) {
        if (action.strategy === 'mean') {
          const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
          fillComputed = formatNumberResult(avg, 2);
        } else {
          nums.sort((a, b) => a - b);
          fillComputed = formatNumberResult(computeMedian(nums), 2);
        }
      }
    }
  }

  let lastNonEmpty = '';
  const rows = table.rows.map(r => {
    const next = [...r];
    const raw = next[colIdx] ?? '';
    let updated = raw;

    switch (action.kind) {
      case 'replace':
        if (action.exact) {
          if (raw === action.find) updated = action.replaceWith;
        } else if (action.find !== '') {
          updated = raw.split(action.find).join(action.replaceWith);
        }
        break;
      case 'fillEmpty':
        if (raw.trim() === '') {
          updated = action.strategy === 'ffill' ? lastNonEmpty : fillComputed;
        } else {
          lastNonEmpty = raw;
        }
        break;
      case 'trim':
        updated = raw.trim().replace(/\s+/g, ' ');
        break;
      case 'stripNumberFormat': {
        const cleaned = raw.trim().replace(/[원,\s]/g, '');
        const parsed = parseNumericValue(cleaned);
        if (parsed !== null) {
          updated = String(parsed);
        }
        break;
      }
      case 'affix':
        if (!action.skipEmpty || raw.trim() !== '') {
          updated = `${action.prefix}${raw}${action.suffix}`;
        }
        break;
      case 'case':
        updated = action.mode === 'upper' ? raw.toUpperCase() : raw.toLowerCase();
        break;
      case 'round': {
        const parsed = parseNumericValue(raw);
        if (parsed !== null) {
          updated = formatNumberResult(parsed, action.decimals);
        }
        break;
      }
    }

    next[colIdx] = updated;
    return next;
  });

  return { ...table, rows };
}

export function trimAllColumns(table: DataTable): DataTable {
  return {
    ...table,
    rows: table.rows.map(r => r.map(c => c.trim().replace(/\s+/g, ' '))),
  };
}

export function sortRows(table: DataTable, colIdx: number, dir: 'asc' | 'desc'): DataTable {
  if (colIdx < 0 || colIdx >= table.headers.length) return table;
  const factor = dir === 'asc' ? 1 : -1;
  const rows = [...table.rows].sort((a, b) => {
    const sa = (a[colIdx] ?? '').trim();
    const sb = (b[colIdx] ?? '').trim();
    if (!sa && !sb) return 0;
    if (!sa) return 1;
    if (!sb) return -1;
    const na = parseNumericValue(sa);
    const nb = parseNumericValue(sb);
    if (na !== null && nb !== null) {
      return (na - nb) * factor;
    }
    return sa.localeCompare(sb, 'ko', { numeric: true }) * factor;
  });
  return { ...table, rows };
}

export type FilterOp =
  | 'contains'
  | 'equals'
  | 'notEquals'
  | 'notEmpty'
  | 'empty'
  | 'gte'
  | 'lte';

export function filterRows(
  table: DataTable,
  opts: { colIdx: number; op: FilterOp; value: string; exclude?: boolean },
): DataTable {
  if (opts.colIdx < 0 || opts.colIdx >= table.headers.length) return table;
  const q = opts.value.trim();
  const qLower = q.toLowerCase();
  const qNum = parseNumericValue(q);

  const rows = table.rows.filter(r => {
    const cell = (r[opts.colIdx] ?? '').trim();
    let matches = false;

    switch (opts.op) {
      case 'contains':
        matches = cell.toLowerCase().includes(qLower);
        break;
      case 'equals':
        matches = cell.toLowerCase() === qLower;
        break;
      case 'notEquals':
        matches = cell.toLowerCase() !== qLower;
        break;
      case 'notEmpty':
        matches = cell !== '';
        break;
      case 'empty':
        matches = cell === '';
        break;
      case 'gte': {
        const cn = parseNumericValue(cell);
        matches = cn !== null && qNum !== null ? cn >= qNum : cell >= q;
        break;
      }
      case 'lte': {
        const cn = parseNumericValue(cell);
        matches = cn !== null && qNum !== null ? cn <= qNum : cell <= q;
        break;
      }
    }

    return opts.exclude ? !matches : matches;
  });

  return { ...table, rows };
}

export function deduplicateRows(table: DataTable, keyColIndices: readonly number[]): DataTable {
  const cols =
    keyColIndices.length > 0
      ? keyColIndices.filter(i => i >= 0 && i < table.headers.length)
      : table.headers.map((_, i) => i);

  const seen = new Set<string>();
  const rows: string[][] = [];
  for (const r of table.rows) {
    const key = cols.map(c => (r[c] ?? '').trim()).join('\u0001');
    if (!seen.has(key)) {
      seen.add(key);
      rows.push(r);
    }
  }
  return { ...table, rows };
}

export function updateCell(
  table: DataTable,
  rowIdx: number,
  colIdx: number,
  value: string,
): DataTable {
  if (rowIdx < 0 || rowIdx >= table.rows.length || colIdx < 0 || colIdx >= table.headers.length) {
    return table;
  }
  const rows = table.rows.map((r, i) => {
    if (i !== rowIdx) return r;
    const next = [...r];
    next[colIdx] = value;
    return next;
  });
  return { ...table, rows };
}

export function addEmptyRow(table: DataTable): DataTable {
  return {
    ...table,
    rows: [...table.rows, Array(table.headers.length).fill('')],
  };
}

export function deleteRow(table: DataTable, rowIdx: number): DataTable {
  if (rowIdx < 0 || rowIdx >= table.rows.length) return table;
  return {
    ...table,
    rows: table.rows.filter((_, i) => i !== rowIdx),
  };
}
