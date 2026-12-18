import type { DataTable, MergeConfig, SourceItem } from '../types';
import { ensureUniqueHeaders, materializeSourceTable } from './parse';

function sourceLabel(src: SourceItem): string {
  const leaf = src.fileName.split(/[\\/]/).pop() ?? src.fileName;
  return src.sheetName ? `${leaf} [${src.sheetName}]` : leaf;
}

function normKey(header: string): string {
  return header.trim().toLowerCase();
}

/** 여러 SourceItem을 선택한 병합 전략(세로 이어붙이기 / 가로 키 병합 / 나란히 붙이기)에 따라 하나로 합친다. */
export function mergeTables(
  sources: readonly SourceItem[],
  config: MergeConfig,
  customTitle?: string,
): DataTable {
  const enabled = sources.filter(s => s.enabled);
  if (enabled.length === 0) {
    throw new Error('병합할 파일(시트)을 하나 이상 선택해 주세요.');
  }

  const tables = enabled.map(src => ({
    src,
    table: materializeSourceTable(src),
  }));

  const defaultTitle =
    customTitle?.trim() ||
    (tables.length === 1
      ? tables[0].table.title
      : `${tables[0].table.title} 외 ${tables.length - 1}건 병합`);

  if (tables.length === 1) {
    const only = tables[0];
    if (config.mode === 'append' && config.addSourceColumn) {
      const srcColTitle = config.sourceColumnName.trim() || '출처';
      const headers = ensureUniqueHeaders([srcColTitle, ...only.table.headers]);
      const label = sourceLabel(only.src);
      const rows = only.table.rows.map(r => [label, ...r]);
      return { title: defaultTitle, headers, rows };
    }
    return {
      title: defaultTitle,
      headers: [...only.table.headers],
      rows: only.table.rows.map(r => [...r]),
    };
  }

  if (config.mode === 'append') {
    return mergeAppend(tables, config, defaultTitle);
  }
  if (config.mode === 'join') {
    return mergeKeyJoin(tables, config, defaultTitle);
  }
  return mergeSideBySide(tables, defaultTitle);
}

function mergeAppend(
  items: { src: SourceItem; table: DataTable }[],
  config: MergeConfig,
  title: string,
): DataTable {
  const srcColTitle = config.sourceColumnName.trim() || '출처';
  let dataHeaders: string[] = [];
  let rows: string[][] = [];

  if (config.appendScope === 'positional') {
    const maxCols = Math.max(...items.map(it => it.table.headers.length), 0);
    const baseHeaders = items[0].table.headers;
    dataHeaders = ensureUniqueHeaders(
      Array.from({ length: maxCols }, (_, i) => baseHeaders[i] || `컬럼_${i + 1}`),
    );
    for (const it of items) {
      const label = sourceLabel(it.src);
      for (const r of it.table.rows) {
        const aligned = Array.from({ length: maxCols }, (_, i) => r[i] ?? '');
        rows.push(config.addSourceColumn ? [label, ...aligned] : aligned);
      }
    }
  } else {
    // union 또는 intersection: 정규화된 컬럼명 기준 매핑
    const orderedKeys: string[] = [];
    const displayByKey = new Map<string, string>();
    const countsByKey = new Map<string, number>();

    for (const it of items) {
      const seenInTable = new Set<string>();
      for (const h of it.table.headers) {
        const k = normKey(h);
        if (!displayByKey.has(k)) {
          displayByKey.set(k, h);
          orderedKeys.push(k);
        }
        if (!seenInTable.has(k)) {
          seenInTable.add(k);
          countsByKey.set(k, (countsByKey.get(k) ?? 0) + 1);
        }
      }
    }

    const activeKeys =
      config.appendScope === 'intersection'
        ? orderedKeys.filter(k => (countsByKey.get(k) ?? 0) === items.length)
        : orderedKeys;

    if (activeKeys.length === 0) {
      throw new Error(
        '모든 파일에 공통으로 들어 있는 컬럼 이름이 없어요. "모든 컬럼 합집합" 또는 "열 순서(위치) 기준"을 선택해 보세요.',
      );
    }

    dataHeaders = ensureUniqueHeaders(activeKeys.map(k => displayByKey.get(k) ?? k));

    for (const it of items) {
      const colIndexByKey = new Map<string, number>();
      it.table.headers.forEach((h, idx) => {
        const k = normKey(h);
        if (!colIndexByKey.has(k)) colIndexByKey.set(k, idx);
      });
      const label = sourceLabel(it.src);
      for (const r of it.table.rows) {
        const aligned = activeKeys.map(k => {
          const idx = colIndexByKey.get(k);
          return idx === undefined ? '' : (r[idx] ?? '');
        });
        rows.push(config.addSourceColumn ? [label, ...aligned] : aligned);
      }
    }
  }

  const finalHeaders = config.addSourceColumn
    ? ensureUniqueHeaders([srcColTitle, ...dataHeaders])
    : dataHeaders;

  return { title, headers: finalHeaders, rows };
}

function mergeKeyJoin(
  items: { src: SourceItem; table: DataTable }[],
  config: MergeConfig,
  title: string,
): DataTable {
  const first = items[0];
  let accHeaders = [...first.table.headers];
  let accRows = first.table.rows.map(r => [...r]);
  const firstKeyIdx = Math.max(
    0,
    Math.min(config.joinKeys[first.src.id] ?? 0, Math.max(0, accHeaders.length - 1)),
  );

  for (let tIdx = 1; tIdx < items.length; tIdx++) {
    const right = items[tIdx];
    const rHeaders = right.table.headers;
    const rKeyIdx = Math.max(
      0,
      Math.min(config.joinKeys[right.src.id] ?? 0, Math.max(0, rHeaders.length - 1)),
    );

    const rNonKeyIndices = rHeaders.map((_, i) => i).filter(i => i !== rKeyIdx);
    const label = sourceLabel(right.src).replace(/\.[^.]+$/, '');
    const existingNorm = new Set(accHeaders.map(normKey));
    const addedHeaders = rNonKeyIndices.map(i => {
      const h = rHeaders[i];
      return existingNorm.has(normKey(h)) ? `${h} (${label})` : h;
    });

    const rightIndex = new Map<string, string[][]>();
    for (const r of right.table.rows) {
      const key = (r[rKeyIdx] ?? '').trim();
      if (!key) continue;
      const list = rightIndex.get(key);
      if (list) list.push(r);
      else rightIndex.set(key, [r]);
    }

    const leftCount = accHeaders.length;
    const rightCount = rNonKeyIndices.length;
    const nextRows: string[][] = [];
    const matchedRightKeys = new Set<string>();

    for (const lRow of accRows) {
      const key = (lRow[firstKeyIdx] ?? '').trim();
      const matches = key ? rightIndex.get(key) : undefined;
      if (matches && matches.length > 0) {
        matchedRightKeys.add(key);
        for (const rRow of matches) {
          nextRows.push([
            ...lRow,
            ...rNonKeyIndices.map(i => rRow[i] ?? ''),
          ]);
        }
      } else if (config.joinKind !== 'inner') {
        nextRows.push([...lRow, ...Array(rightCount).fill('')]);
      }
    }

    if (config.joinKind === 'outer') {
      for (const rRow of right.table.rows) {
        const key = (rRow[rKeyIdx] ?? '').trim();
        if (key && matchedRightKeys.has(key)) continue;
        const emptyLeft = Array(leftCount).fill('');
        if (firstKeyIdx < leftCount) {
          emptyLeft[firstKeyIdx] = key;
        }
        nextRows.push([
          ...emptyLeft,
          ...rNonKeyIndices.map(i => rRow[i] ?? ''),
        ]);
      }
    }

    accHeaders = ensureUniqueHeaders([...accHeaders, ...addedHeaders]);
    accRows = nextRows;
  }

  return { title, headers: accHeaders, rows: accRows };
}

function mergeSideBySide(
  items: { src: SourceItem; table: DataTable }[],
  title: string,
): DataTable {
  const maxRows = Math.max(...items.map(it => it.table.rows.length), 0);
  const rawHeaders: string[] = [];
  const usedNorm = new Set<string>();

  for (const it of items) {
    const label = sourceLabel(it.src).replace(/\.[^.]+$/, '');
    for (const h of it.table.headers) {
      const k = normKey(h);
      if (usedNorm.has(k)) {
        rawHeaders.push(`${h} (${label})`);
      } else {
        usedNorm.add(k);
        rawHeaders.push(h);
      }
    }
  }

  const headers = ensureUniqueHeaders(rawHeaders);
  const rows: string[][] = [];
  for (let rIdx = 0; rIdx < maxRows; rIdx++) {
    const mergedRow: string[] = [];
    for (const it of items) {
      const width = it.table.headers.length;
      const srcRow = it.table.rows[rIdx];
      for (let c = 0; c < width; c++) {
        mergedRow.push(srcRow ? (srcRow[c] ?? '') : '');
      }
    }
    rows.push(mergedRow);
  }

  return { title, headers, rows };
}

/** 여러 파일에서 공통으로 등장하는 키 컬럼을 자동으로 추정해 joinKeys 초기값을 채운다. */
export function suggestJoinKeys(sources: readonly SourceItem[]): Record<string, number> {
  const enabled = sources.filter(s => s.enabled);
  const result: Record<string, number> = {};
  if (enabled.length === 0) return result;

  const tables = enabled.map(s => ({ id: s.id, headers: materializeSourceTable(s).headers }));
  const freq = new Map<string, number>();
  for (const t of tables) {
    const seen = new Set<string>();
    for (const h of t.headers) {
      const k = normKey(h);
      if (!seen.has(k)) {
        seen.add(k);
        freq.set(k, (freq.get(k) ?? 0) + 1);
      }
    }
  }

  let commonKey: string | null = null;
  for (const h of tables[0].headers) {
    const k = normKey(h);
    if ((freq.get(k) ?? 0) === tables.length) {
      commonKey = k;
      break;
    }
  }

  for (const t of tables) {
    if (commonKey) {
      const idx = t.headers.findIndex(h => normKey(h) === commonKey);
      result[t.id] = idx >= 0 ? idx : 0;
    } else {
      result[t.id] = 0;
    }
  }
  return result;
}
