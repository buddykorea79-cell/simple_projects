// 영수증 모아찍기 — A4 배치 계산 (DOM 없이 순수 계산만 하므로 테스트하기 쉽다)

export const A4 = { w: 210, h: 297 }; // mm

/** 한 장에 넣을 개수 → [열, 행] (세로 A4 기준) */
const GRIDS = { 1: [1, 1], 2: [1, 2], 3: [3, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3] };
export const PER_PAGE_OPTIONS = Object.keys(GRIDS).map(Number);

/** 용지 크기(mm). landscape 이면 가로로 눕힌다. */
export function pageSize(landscape) {
  return landscape ? { w: A4.h, h: A4.w } : { ...A4 };
}

/** 열·행 수. 가로 용지에서 1×2 같은 배치는 2×1 로 뒤집어 칸이 덜 길쭉하게 만든다. */
export function gridFor(perPage, landscape) {
  const g = GRIDS[perPage] ?? GRIDS[4];
  if (!landscape) return { cols: g[0], rows: g[1] };
  return { cols: Math.max(g[0], g[1]), rows: Math.min(g[0], g[1]) };
}

/** 한 장 안의 칸 위치들(mm). 왼쪽 위부터 가로로 채운다. */
export function cells({ perPage, landscape = false, margin = 10, gap = 6 }) {
  const page = pageSize(landscape);
  const { cols, rows } = gridFor(perPage, landscape);
  const w = (page.w - margin * 2 - gap * (cols - 1)) / cols;
  const h = (page.h - margin * 2 - gap * (rows - 1)) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({ x: margin + c * (w + gap), y: margin + r * (h + gap), w, h });
    }
  }
  return out;
}

/** 이미지(iw×ih)를 칸 안에 비율을 지키며 최대한 크게, 가운데 정렬로 넣은 위치 */
export function fit(iw, ih, cell) {
  const s = Math.min(cell.w / iw, cell.h / ih);
  const w = iw * s, h = ih * s;
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

/**
 * 이미지(iw×ih 픽셀)를 칸에 놓는 위치(mm). 가로세로 비율은 항상 지킨다.
 * - mode 'fit'      : 칸에 꽉 차는 크기가 100%
 * - mode 'original' : 원본 실제 크기(mmPerPx)가 100%
 * scale(%)로 키우거나 줄이되, 칸을 넘으면 칸에 맞게 줄인다(clamped=true).
 * align 'center' 는 칸 가운데, 'top' 은 칸 위쪽 가운데에 둔다.
 */
export function place(iw, ih, cell, { mode = 'fit', scale = 100, mmPerPx = 25.4 / 96, align = 'center' } = {}) {
  const fitS = Math.min(cell.w / iw, cell.h / ih);
  let s = (mode === 'original' ? mmPerPx : fitS) * (scale / 100);
  const clamped = s > fitS + 1e-9;
  if (clamped) s = fitS;
  const w = iw * s, h = ih * s;
  const y = align === 'top' ? cell.y : cell.y + (cell.h - h) / 2;
  return { x: cell.x + (cell.w - w) / 2, y, w, h, clamped };
}

/** 영수증 목록을 장(페이지) 단위로 나눈다 */
export function paginate(items, perPage) {
  const pages = [];
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage));
  return pages;
}

/** 배열에서 from 위치의 항목을 to 위치로 옮긴 새 배열 */
export function move(list, from, to) {
  if (from === to || from < 0 || from >= list.length) return list.slice();
  const next = list.slice();
  const [it] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, it);
  return next;
}

/**
 * 밝은 여백을 잘라낸 영역. data 는 RGBA 픽셀 배열(ImageData.data).
 * 내용이 거의 없으면(전체의 2% 미만) null 을 돌려 자르지 않게 한다.
 */
export function contentBox(data, width, height, threshold = 235) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3] / 255;
      // 투명한 곳은 흰 종이로 본다
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a);
      if (lum < threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw < width * 0.02 || bh < height * 0.02) return null;
  return { x: x0, y: y0, w: bw, h: bh };
}
