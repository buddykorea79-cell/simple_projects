// 영수증 모아찍기 — A4 배치 계산 (DOM 없이 순수 계산만 하므로 테스트하기 쉽다)

export const A4 = { w: 210, h: 297 }; // mm

/** 한 장에 넣을 수 있는 영수증 개수 */
export const PER_PAGE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 용지 크기(mm). landscape 이면 가로로 눕힌다. */
export function pageSize(landscape) {
  return landscape ? { w: A4.h, h: A4.w } : { ...A4 };
}

function cellSize(page, margin, gap, cols, rows) {
  return {
    w: (page.w - margin * 2 - gap * (cols - 1)) / cols,
    h: (page.h - margin * 2 - gap * (rows - 1)) / rows,
  };
}

/**
 * 한 장에 n 개를 넣을 열·행 수를 고른다.
 * 영수증의 가로/세로 비율(aspect = 가로 ÷ 세로)을 보고, 칸에 맞췄을 때 영수증이 가장 크게 보이는 배치를 고른다.
 * 예) 세로로 긴 영수증 2장 → 세로 A4 에서는 나란히(2열×1행), 가로로 긴 영수증 2장 → 위아래(1열×2행).
 */
export function gridFor(n, { landscape = false, margin = 10, gap = 6, aspect = 0.5 } = {}) {
  const page = pageSize(landscape);
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    if (cols * (rows - 1) >= n) continue; // 통째로 빈 줄이 생기는 배치는 뺀다
    const c = cellSize(page, margin, gap, cols, rows);
    if (c.w <= 0 || c.h <= 0) continue;
    const fw = Math.min(c.w, c.h * aspect);  // 칸에 맞춘 영수증 가로(mm)
    const area = fw * (fw / aspect);
    const empty = cols * rows - n;
    // 크기가 거의 같으면(3% 이내) 빈 칸이 적은 배치를 고른다
    if (!best || area > best.area * 1.03 || (area > best.area * 0.97 && empty < best.empty)) {
      best = { cols, rows, area, empty };
    }
  }
  return best ? { cols: best.cols, rows: best.rows } : { cols: 1, rows: n };
}

/** 한 장 안의 칸 위치들(mm). 정확히 perPage 개를 왼쪽 위부터 가로로 채우고, 덜 찬 마지막 줄은 가운데로 모은다. */
export function cells({ perPage, landscape = false, margin = 10, gap = 6, aspect = 0.5 }) {
  const page = pageSize(landscape);
  const { cols, rows } = gridFor(perPage, { landscape, margin, gap, aspect });
  const { w, h } = cellSize(page, margin, gap, cols, rows);
  const out = [];
  const lastCount = perPage - cols * (rows - 1); // 마지막 줄에 들어갈 개수
  for (let r = 0; r < rows; r++) {
    const n = r === rows - 1 ? lastCount : cols;
    const shift = ((cols - n) * (w + gap)) / 2; // 덜 찬 마지막 줄은 가운데로 모은다
    for (let c = 0; c < n; c++) {
      out.push({ x: margin + shift + c * (w + gap), y: margin + r * (h + gap), w, h });
    }
  }
  return out;
}

/** 여러 영수증의 대표 가로/세로 비율(중앙값). 없으면 세로로 긴 영수증(0.5)으로 본다. */
export function medianAspect(sizes) {
  const a = sizes.filter((s) => s.w > 0 && s.h > 0).map((s) => s.w / s.h).sort((x, y) => x - y);
  if (!a.length) return 0.5;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.sqrt(a[m - 1] * a[m]);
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
