import Papa from 'papaparse';
import type { DataTable, SourceItem } from '../types';
import { isBlankRow, parseNumericValue } from './parse';

let idCounter = 0;
export function nextSourceId(): string {
  idCounter += 1;
  return `src-${Date.now()}-${idCounter}`;
}

export function isSupportedDataFile(name: string): boolean {
  const leaf = name.split(/[\\/]/).pop() ?? name;
  if (!leaf || leaf.startsWith('~$')) return false;
  if (/^(\.ds_store|thumbs\.db)$/i.test(leaf)) return false;
  return /\.(csv|tsv|txt|xlsx|xlsm|xls|ods|json)$/i.test(leaf);
}

interface FsEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface FsFileEntry extends FsEntry {
  file: (success: (f: File) => void, error?: (err: unknown) => void) => void;
}

interface FsDirectoryReader {
  readEntries: (success: (entries: FsEntry[]) => void, error?: (err: unknown) => void) => void;
}

interface FsDirectoryEntry extends FsEntry {
  createReader: () => FsDirectoryReader;
}

async function readDirectoryAll(dir: FsDirectoryEntry): Promise<FsEntry[]> {
  const reader = dir.createReader();
  const entries: FsEntry[] = [];
  // Chromium의 readEntries는 한 번에 최대 100개만 돌려줄 수 있으므로 빈 배열이 나올 때까지 반복한다.
  while (true) {
    const batch = await new Promise<FsEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    entries.push(...batch);
  }
  return entries;
}

async function collectEntryFiles(entry: FsEntry, prefixPath: string): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FsFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    if (!isSupportedDataFile(file.name)) return [];
    if (prefixPath && !file.webkitRelativePath) {
      // 드래그한 폴더 경로를 표시용으로 유지할 수 있도록 새 File 객체 대신 프로퍼티가 없을 때만 참고한다.
      Object.defineProperty(file, 'webkitRelativePath', {
        value: `${prefixPath}/${file.name}`,
        configurable: true,
      });
    }
    return [file];
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FsDirectoryEntry;
    const children = await readDirectoryAll(dirEntry);
    const nextPrefix = prefixPath ? `${prefixPath}/${entry.name}` : entry.name;
    const nested = await Promise.all(children.map(ch => collectEntryFiles(ch, nextPrefix)));
    return nested.flat();
  }
  return [];
}

/** 드래그 앤 드롭(파일 여러 개 또는 폴더 통째로)에서 지원하는 데이터 파일들을 재귀적으로 수집한다. */
export async function extractFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = dt.items ? Array.from(dt.items) : [];
  const entries: FsEntry[] = [];
  for (const item of items) {
    const raw = item.webkitGetAsEntry?.() as unknown as FsEntry | null | undefined;
    if (raw) entries.push(raw);
  }

  if (entries.length > 0) {
    const collected = await Promise.all(entries.map(e => collectEntryFiles(e, '')));
    return collected.flat().sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'ko'));
  }

  return Array.from(dt.files)
    .filter(f => isSupportedDataFile(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

function cellText(v: unknown): string {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    const date = `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
    const hasTime = v.getHours() || v.getMinutes() || v.getSeconds();
    return hasTime ? `${date} ${p(v.getHours())}:${p(v.getMinutes())}${v.getSeconds() ? ':' + p(v.getSeconds()) : ''}` : date;
  }
  if (typeof v === 'number') {
    return Number.isInteger(v)
      ? v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 })
      : String(v);
  }
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function trimTrailingBlankRows(raw: string[][]): string[][] {
  const rows = [...raw];
  while (rows.length > 0 && isBlankRow(rows[rows.length - 1])) {
    rows.pop();
  }
  return rows;
}

function firstNonBlankIndex(rows: readonly string[][]): number {
  const idx = rows.findIndex(r => !isBlankRow(r));
  return idx >= 0 ? idx : 0;
}

export function decodeTextBuffer(buf: ArrayBuffer): string {
  let text = new TextDecoder('utf-8').decode(buf);
  if ((text.match(/\uFFFD/g) ?? []).length > 0) {
    text = new TextDecoder('euc-kr').decode(buf);
  }
  return text.replace(/^\uFEFF/, '');
}

export function parseCsvOrTsvToRawRows(text: string, delimiter?: string): string[][] {
  const res = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    delimiter: delimiter ?? '',
    skipEmptyLines: false,
  });
  return trimTrailingBlankRows(res.data.map(r => r.map(c => String(c ?? '').trim())));
}

export function parseJsonToRawRows(text: string): string[][] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('JSON 형식이 올바르지 않아요.');
  }

  let target: unknown = parsed;
  if (target && !Array.isArray(target) && typeof target === 'object') {
    const obj = target as Record<string, unknown>;
    if (Array.isArray(obj.data)) target = obj.data;
    else if (Array.isArray(obj.items)) target = obj.items;
    else if (Array.isArray(obj.rows)) target = obj.rows;
    else target = [obj];
  }

  if (!Array.isArray(target) || target.length === 0) {
    throw new Error('JSON 파일에 표로 변환할 데이터가 비어 있어요.');
  }

  if (Array.isArray(target[0])) {
    return trimTrailingBlankRows(
      (target as unknown[][]).map(r => (Array.isArray(r) ? r.map(c => cellText(c).trim()) : [cellText(r).trim()])),
    );
  }

  if (typeof target[0] === 'object' && target[0] !== null) {
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const item of target) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        for (const k of Object.keys(item as Record<string, unknown>)) {
          if (!seen.has(k)) {
            seen.add(k);
            keys.push(k);
          }
        }
      }
    }
    const rows = (target as Record<string, unknown>[]).map(item =>
      keys.map(k => cellText(item && typeof item === 'object' ? item[k] : '').trim()),
    );
    return trimTrailingBlankRows([keys, ...rows]);
  }

  return [['값'], ...target.map(v => [cellText(v).trim()])];
}

/** 파일 하나를 읽어 시트별 SourceItem 목록으로 변환한다. */
export async function readFileToSources(file: File): Promise<SourceItem[]> {
  const displayName = file.webkitRelativePath || file.name;
  const lower = file.name.toLowerCase();

  if (/\.(xlsx|xlsm|xls|ods)$/i.test(lower)) {
    const XLSX = await import('xlsx');
    let wb: import('xlsx').WorkBook;
    try {
      const buf = await file.arrayBuffer();
      wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true, dense: true });
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e);
      if (/password|encrypt/i.test(msg)) {
        throw new Error(`${file.name}: 암호가 걸린 엑셀 파일은 읽을 수 없어요. 암호를 해제한 뒤 올려 주세요.`);
      }
      throw new Error(`${file.name}: 엑셀 파일을 읽지 못했어요.`);
    }

    const items: SourceItem[] = [];
    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: true,
        defval: '',
        blankrows: true,
      });
      const rawRows = trimTrailingBlankRows(aoa.map(r => r.map(c => cellText(c).trim())));
      if (rawRows.length === 0) continue;
      items.push({
        id: nextSourceId(),
        fileName: displayName,
        sheetName: wb.SheetNames.length > 1 ? sheetName : undefined,
        rawRows,
        headerRowIndex: firstNonBlankIndex(rawRows),
        useFirstRowAsHeader: true,
        enabled: true,
      });
    }
    if (items.length === 0) {
      throw new Error(`${file.name}: 내용이 있는 시트가 없어요.`);
    }
    return items;
  }

  if (lower.endsWith('.json')) {
    const text = decodeTextBuffer(await file.arrayBuffer());
    const rawRows = parseJsonToRawRows(text);
    return [
      {
        id: nextSourceId(),
        fileName: displayName,
        rawRows,
        headerRowIndex: firstNonBlankIndex(rawRows),
        useFirstRowAsHeader: true,
        enabled: true,
      },
    ];
  }

  if (/\.(csv|tsv|txt)$/i.test(lower)) {
    const text = decodeTextBuffer(await file.arrayBuffer());
    const rawRows = parseCsvOrTsvToRawRows(text, lower.endsWith('.tsv') ? '\t' : undefined);
    if (rawRows.length === 0) {
      throw new Error(`${file.name}: 파일에 데이터가 없어요.`);
    }
    return [
      {
        id: nextSourceId(),
        fileName: displayName,
        rawRows,
        headerRowIndex: firstNonBlankIndex(rawRows),
        useFirstRowAsHeader: true,
        enabled: true,
      },
    ];
  }

  throw new Error(`${file.name}: 지원하지 않는 파일 형식이에요. (CSV, TSV, TXT, XLSX, XLS, ODS, JSON 지원)`);
}

function escapeCsvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** UTF-8 BOM 포함 CSV 문자열 생성 (선택 시 첫 줄에 데이터 타이틀 포함) */
export function buildCsvString(table: DataTable, includeTitleRow: boolean): string {
  const lines: string[] = [];
  if (includeTitleRow && table.title.trim()) {
    lines.push(escapeCsvCell(table.title.trim()));
  }
  lines.push(table.headers.map(escapeCsvCell).join(','));
  for (const row of table.rows) {
    lines.push(table.headers.map((_, i) => escapeCsvCell(row[i] ?? '')).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function buildTsvString(table: DataTable): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const lines = [table.headers.map(clean).join('\t')];
  for (const row of table.rows) {
    lines.push(table.headers.map((_, i) => clean(row[i] ?? '')).join('\t'));
  }
  return lines.join('\r\n');
}

export function buildJsonString(table: DataTable): string {
  const records = table.rows.map(row => {
    const obj: Record<string, string> = {};
    table.headers.forEach((h, i) => {
      obj[h] = row[i] ?? '';
    });
    return obj;
  });
  return JSON.stringify(records, null, 2);
}

function toExcelCellValue(raw: string): string | number {
  const s = raw.trim();
  if (!s) return '';
  // 0으로 시작하는 여러 자리 코드(예: 01012345678, 007)는 앞자리 0이 사라지지 않게 문자열로 유지한다.
  if (/^0\d+$/.test(s)) return s;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) {
    const n = parseNumericValue(s);
    if (n !== null) return n;
  }
  return raw;
}

export async function buildXlsxBlob(
  table: DataTable,
  sheetName: string,
  includeTitleRow: boolean,
): Promise<Blob> {
  const XLSX = await import('xlsx');
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, '_').trim().slice(0, 31) || '데이터';
  const aoa: (string | number)[][] = [];
  if (includeTitleRow && table.title.trim()) {
    aoa.push([table.title.trim()]);
  }
  aoa.push([...table.headers]);
  for (const row of table.rows) {
    aoa.push(table.headers.map((_, i) => toExcelCellValue(row[i] ?? '')));
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = table.headers.map((h, colIdx) => {
    let maxLen = h.length * 1.4;
    for (let r = 0; r < Math.min(table.rows.length, 200); r++) {
      const len = (table.rows[r][colIdx] ?? '').length * 1.15;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.max(10, Math.min(40, Math.ceil(maxLen) + 2)) };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function sanitizeFileName(name: string, fallback = '데이터'): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || fallback;
}

export function downloadBlob(
  filename: string,
  content: string | Blob,
  mimeType = 'text/csv;charset=utf-8',
): void {
  const blob = typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
