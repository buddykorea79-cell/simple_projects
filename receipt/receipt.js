// 영수증 모아찍기 — 사진·PDF 영수증을 A4에 모아 PDF로 내려받는다.
// 모든 처리는 브라우저 안에서만 한다(서버 전송·저장 없음).
import { PER_PAGE_OPTIONS, cells, gridFor, medianAspect, place, paginate, move, pageSize, contentBox } from './layout.mjs';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const $ = (s) => document.querySelector(s);
const MAX_SIDE = 1600;        // 불러온 이미지·PDF 쪽의 긴 변 최대 픽셀 (메모리를 아끼려고 이 이상은 줄인다)
const MAX_PDF_PAGES = 10;     // PDF 한 파일에서 불러오는 최대 쪽수
const PREVIEW_SIDE = 900;     // 미리보기용 이미지 긴 변
const PX_PER_MM = 8;          // PDF·인쇄에 넣는 해상도 (약 200dpi)
// pdf.js 가 한글 글꼴(CMap)·표준 글꼴·이미지 디코더를 찾는 곳. 빌드 때 vite.config.ts 가 receipt/pdfjs/ 로 복사한다.
const PDFJS_ASSETS = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : './pdfjs/';

const state = {
  items: [],                  // { id, name, canvas, mmPerPx, box, rotation, scale(null=전체 설정), cache }
  sizeMode: 'fit',            // 'fit' 종이(칸)에 맞추기 | 'original' 원본 크기
  scale: 100,                 // 전체 크기 %
  align: 'center',            // 칸 안 위치: 'center' | 'top'
  selected: null,             // 선택한 영수증 id
  zoom: 1,                    // 미리보기 크기 단계 0~2
  perPage: 4,
  landscape: false,
  margin: 10,
  gap: 6,
  trim: true,
  cutlines: false,
  numbers: false,
};
let nextId = 1;

/* ───────── 파일 불러오기 ───────── */

function whiteCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

async function imageToCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = whiteCanvas(img.naturalWidth * s, img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    // 사진에는 실제 크기 정보가 없으니 화면 기준(96dpi)으로 본다
    return { canvas: c, mmPerPx: 25.4 / 96 / s };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    return m;
  });
  return pdfjsPromise;
}

/** PDF를 쪽마다 그림으로 바꿔 onPage 로 하나씩 넘긴다(한꺼번에 쌓아 두지 않는다). 전체 쪽수를 돌려준다. */
async function pdfToCanvases(file, onPage) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${PDFJS_ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_ASSETS}standard_fonts/`,
    wasmUrl: `${PDFJS_ASSETS}wasm/`,
  });
  const doc = await task.promise;
  try {
    const count = Math.min(doc.numPages, MAX_PDF_PAGES);
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, MAX_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const c = whiteCanvas(viewport.width, viewport.height);
      await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport, background: '#ffffff' }).promise;
      page.cleanup();
      onPage({ canvas: c, mmPerPx: 25.4 / 72 / scale }, n, count); // PDF는 실제 크기(1pt = 1/72인치)
    }
    return doc.numPages;
  } finally {
    task.destroy();
  }
}

/** 흰 여백을 뺀 영역(원본 픽셀 좌표). 계산은 작게 줄인 사본으로 빠르게 한다. */
function findContentBox(canvas) {
  const s = Math.min(1, 600 / Math.max(canvas.width, canvas.height));
  const small = whiteCanvas(canvas.width * s, canvas.height * s);
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const box = contentBox(ctx.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
  if (!box) return null;
  const pad = Math.round(Math.min(canvas.width, canvas.height) * 0.02);
  const x = Math.max(0, Math.floor(box.x / s) - pad);
  const y = Math.max(0, Math.floor(box.y / s) - pad);
  const x2 = Math.min(canvas.width, Math.ceil((box.x + box.w) / s) + pad);
  const y2 = Math.min(canvas.height, Math.ceil((box.y + box.h) / s) + pad);
  // 거의 안 줄어들면 자르지 않는다
  if ((x2 - x) * (y2 - y) > canvas.width * canvas.height * 0.97) return null;
  return { x, y, w: x2 - x, h: y2 - y };
}

function addCanvas({ canvas, mmPerPx }, name) {
  state.items.push({ id: nextId++, name, canvas, mmPerPx, box: findContentBox(canvas), rotation: 0, scale: null, cache: new Map() });
}

const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name);

async function addFiles(fileList) {
  const files = [...fileList].filter((f) => isPdf(f) || isImage(f));
  const skipped = fileList.length - files.length;
  if (!files.length) {
    if (skipped) toast('사진(JPG·PNG)이나 PDF 파일만 올릴 수 있어요.');
    return;
  }
  const failed = [];
  const cut = [];     // 10쪽이 넘어 앞부분만 넣은 PDF
  setNotice(null);
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    setBusy(`불러오는 중… (${i + 1}/${files.length}) ${f.name}`);
    try {
      if (isPdf(f)) {
        const total = await pdfToCanvases(f, (page, n, count) => {
          setBusy(`불러오는 중… (${i + 1}/${files.length}) ${f.name} · ${n}/${count}쪽`);
          addCanvas(page, count > 1 ? `${f.name} · ${n}쪽` : f.name);
          render();
        });
        if (total > MAX_PDF_PAGES) cut.push(`${f.name}(전체 ${total}쪽)`);
      } else {
        addCanvas(await imageToCanvas(f), f.name);
      }
    } catch (err) {
      console.error(err);
      failed.push(f.name);
    }
    render();
  }
  setBusy(null);
  if (cut.length) {
    const msg = `PDF는 한 파일에 ${MAX_PDF_PAGES}쪽까지만 불러와요. ${cut.join(', ')}은(는) 앞의 ${MAX_PDF_PAGES}쪽만 넣었어요. 나머지 쪽이 필요하면 PDF를 ${MAX_PDF_PAGES}쪽씩 나눠서 올려 주세요.`;
    setNotice(msg);
    toast(`PDF는 ${MAX_PDF_PAGES}쪽까지만 불러와요. 앞의 ${MAX_PDF_PAGES}쪽만 넣었어요.`, 6000);
  }
  if (failed.length) toast(`열지 못한 파일이 있어요: ${failed.join(', ')}${failed.some((n) => /\.hei[cf]$/i.test(n)) ? ' (HEIC는 JPG로 바꿔서 올려 주세요)' : ''}`);
  else if (skipped) toast(`지원하지 않는 파일 ${skipped}개는 건너뛰었어요.`);
}

/* ───────── 영수증 한 장을 그리기 ───────── */

/** 자르기·회전을 적용한 캔버스 (설정별로 캐시) */
function processed(item) {
  const key = `${state.trim && item.box ? 'trim' : 'full'}:${item.rotation}`;
  if (item.cache.has(key)) return item.cache.get(key);
  const b = state.trim && item.box ? item.box : { x: 0, y: 0, w: item.canvas.width, h: item.canvas.height };
  const turned = item.rotation % 180 !== 0;
  const c = whiteCanvas(turned ? b.h : b.w, turned ? b.w : b.h);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((item.rotation * Math.PI) / 180);
  ctx.drawImage(item.canvas, b.x, b.y, b.w, b.h, -b.w / 2, -b.h / 2, b.w, b.h);
  const entry = { canvas: c, urls: new Map() };
  item.cache.set(key, entry);
  return entry;
}

/** 긴 변이 maxSide 이하인 JPEG 데이터 URL */
function jpegUrl(item, maxSide, quality = 0.9) {
  const p = processed(item);
  const k = `${maxSide}:${quality}`;
  if (p.urls.has(k)) return p.urls.get(k);
  const src = p.canvas;
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  let out = src;
  if (s < 1) {
    out = whiteCanvas(src.width * s, src.height * s);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, out.width, out.height);
  }
  const url = out.toDataURL('image/jpeg', quality);
  p.urls.set(k, url);
  return url;
}

/* ───────── 배치 ───────── */

const itemScale = (item) => item.scale ?? state.scale;
const scaleMax = () => (state.sizeMode === 'fit' ? 100 : 200);

/** 지금 영수증들의 대표 가로/세로 비율(배치 칸 모양을 정하는 데 쓴다) */
const currentAspect = () => medianAspect(state.items.map((it) => { const c = processed(it).canvas; return { w: c.width, h: c.height }; }));

function layoutPages() {
  const opts = { perPage: state.perPage, landscape: state.landscape, margin: state.margin, gap: state.gap, aspect: currentAspect() };
  const slots = cells(opts);
  const page = pageSize(state.landscape);
  const pad = state.cutlines ? 2 : 0;
  const top = state.numbers ? 5 : pad;
  return {
    page,
    pages: paginate(state.items, state.perPage).map((list, pi) =>
      list.map((item, i) => {
        const cell = slots[i];
        const inner = { x: cell.x + pad, y: cell.y + top, w: cell.w - pad * 2, h: cell.h - top - pad };
        const p = processed(item).canvas;
        const img = place(p.width, p.height, inner, {
          mode: state.sizeMode,
          scale: Math.min(itemScale(item), scaleMax()),
          mmPerPx: item.mmPerPx,
          align: state.align,
        });
        return { item, no: pi * state.perPage + i + 1, cell, img };
      }),
    ),
  };
}

/** A4 한 장. preview 이면 선택 표시·클릭 선택·줄임 표시를 붙인다(인쇄에는 안 붙음). */
function sheetElement(page, slots, imgSide, preview = false) {
  const pct = (v, total) => `${(v / total) * 100}%`;
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.style.aspectRatio = `${page.w} / ${page.h}`;
  for (const s of slots) {
    if (state.cutlines) {
      const box = document.createElement('div');
      box.className = 'cell';
      Object.assign(box.style, { left: pct(s.cell.x, page.w), top: pct(s.cell.y, page.h), width: pct(s.cell.w, page.w), height: pct(s.cell.h, page.h) });
      sheet.append(box);
    }
    const img = document.createElement('img');
    img.alt = s.item.name;
    img.src = jpegUrl(s.item, imgSide(s), imgSide(s) > PREVIEW_SIDE ? 0.9 : 0.82);
    Object.assign(img.style, { left: pct(s.img.x, page.w), top: pct(s.img.y, page.h), width: pct(s.img.w, page.w), height: pct(s.img.h, page.h) });
    if (preview) {
      img.dataset.id = s.item.id;
      img.classList.toggle('selected', s.item.id === state.selected);
      img.title = `${s.no}. ${s.item.name} — 눌러서 크기 조절`;
    }
    sheet.append(img);
    if (preview && s.img.clamped) {
      const tag = document.createElement('span');
      tag.className = 'clamp-tag';
      tag.textContent = '칸에 맞춰 줄임';
      Object.assign(tag.style, { left: pct(s.img.x + s.img.w / 2, page.w), top: pct(s.img.y + s.img.h, page.h) });
      sheet.append(tag);
    }
    if (state.numbers) {
      const no = document.createElement('span');
      no.className = 'no';
      no.textContent = s.no;
      Object.assign(no.style, { left: pct(s.cell.x + 1.5, page.w), top: pct(s.cell.y + 0.6, page.h) });
      sheet.append(no);
    }
  }
  return sheet;
}

const printSide = (s) => Math.ceil(Math.max(s.img.w, s.img.h) * PX_PER_MM);

/* ───────── 화면 그리기 ───────── */

const listEl = $('#item-list');
const pagesEl = $('#pages');
const emptyEl = pagesEl.querySelector('.empty');
const sizeLabel = (item) => `${state.sizeMode === 'fit' ? '맞춤' : '원본'} ${Math.min(itemScale(item), scaleMax())}%${item.scale != null ? ' · 개별' : ''}`;

function renderList() {
  listEl.replaceChildren();
  state.items.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = 'item';
    li.classList.toggle('selected', item.id === state.selected);
    li.draggable = true;
    li.dataset.index = i;
    li.innerHTML = `
      <span class="grip" aria-hidden="true"><svg><use href="#i-grip"/></svg></span>
      <span class="item-no">${i + 1}</span>
      <img alt="">
      <button type="button" class="item-main" data-act="select" aria-pressed="${item.id === state.selected}">
        <span class="item-name"></span>
        <span class="item-size"></span>
      </button>
      <span class="item-tools">
        <button type="button" data-act="left" aria-label="앞으로" title="앞으로" ${i === 0 ? 'disabled' : ''}><svg><use href="#i-up"/></svg></button>
        <button type="button" data-act="right" aria-label="뒤로" title="뒤로" ${i === state.items.length - 1 ? 'disabled' : ''}><svg><use href="#i-down"/></svg></button>
        <button type="button" data-act="rotate" aria-label="오른쪽으로 90도 회전" title="회전"><svg><use href="#i-rotate"/></svg></button>
        <button type="button" data-act="remove" aria-label="삭제" title="삭제"><svg><use href="#i-trash"/></svg></button>
      </span>`;
    li.querySelector('img').src = jpegUrl(item, 240, 0.8);
    li.querySelector('.item-name').textContent = item.name;
    li.querySelector('.item-size').textContent = sizeLabel(item);
    li.title = item.name;
    listEl.append(li);
  });
}

function renderPreview() {
  pagesEl.querySelectorAll('.sheet-wrap').forEach((n) => n.remove());
  emptyEl.hidden = state.items.length > 0;
  const { page, pages } = layoutPages();
  pages.forEach((slots, i) => {
    const wrap = document.createElement('figure');
    wrap.className = 'sheet-wrap';
    wrap.append(sheetElement(page, slots, () => PREVIEW_SIDE, true));
    const cap = document.createElement('figcaption');
    cap.textContent = `${i + 1} / ${pages.length}`;
    wrap.append(cap);
    pagesEl.append(wrap);
  });
  pagesEl.classList.toggle('landscape', state.landscape);
  pagesEl.dataset.zoom = state.zoom;
  $('#page-count').textContent = `${pages.length}쪽 · 영수증 ${state.items.length}장`;
  const g = gridFor(state.perPage, { landscape: state.landscape, margin: state.margin, gap: state.gap, aspect: currentAspect() });
  $('#grid-hint').textContent = state.perPage === 1
    ? '한 장에 영수증 1개를 크게 넣어요.'
    : `${g.cols}열 × ${g.rows}줄로 놓아요. 영수증 모양에 맞춰 가장 크게 보이는 배치를 자동으로 골랐어요.`;
  $('#zoom-out').disabled = state.zoom <= 0;
  $('#zoom-in').disabled = state.zoom >= 2;
}

/** 크기 패널(전체 % 와 선택한 영수증 %) 상태를 화면에 맞춘다 */
function syncSize() {
  document.querySelectorAll('[data-size-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sizeMode === state.sizeMode)));
  document.querySelectorAll('[data-align]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.align === state.align)));
  const max = scaleMax();
  const all = Math.min(state.scale, max);
  for (const el of [$('#scale'), $('#scale-num')]) { el.max = max; el.value = all; }
  $('#scale-hint').textContent = state.sizeMode === 'fit'
    ? '100%는 칸에 꽉 차는 크기예요.'
    : '100%는 실제 크기예요. PDF는 원래 크기, 사진은 화면(96dpi) 기준이에요. 칸보다 크면 칸에 맞춰 줄여요.';
  document.querySelectorAll('.scale-presets button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.scale) === all)));

  const item = state.items.find((it) => it.id === state.selected);
  const box = $('#item-size');
  box.hidden = !item;
  if (item) {
    const v = Math.min(itemScale(item), max);
    $('#item-size-name').textContent = `${state.items.indexOf(item) + 1}. ${item.name}`;
    for (const el of [$('#item-scale'), $('#item-scale-num')]) { el.max = max; el.value = v; }
    $('#item-scale-reset').disabled = item.scale == null;
  }
}

function render() {
  const n = state.items.length;
  if (state.selected != null && !state.items.some((it) => it.id === state.selected)) state.selected = null;
  $('#item-count').textContent = `${n}장`;
  $('#clear-all').disabled = !n;
  $('#download').disabled = !n;
  $('#print').disabled = !n;
  document.body.classList.toggle('has-items', n > 0);
  renderList();
  syncSize();
  renderPreview();
}

/* ───────── PDF 만들기 ───────── */

async function downloadPdf() {
  if (!state.items.length) return;
  setBusy('PDF 만드는 중…');
  try {
    const { jsPDF } = await import('jspdf');
    const { pages } = layoutPages();
    const doc = new jsPDF({ orientation: state.landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
    pages.forEach((slots, pi) => {
      if (pi > 0) doc.addPage('a4', state.landscape ? 'landscape' : 'portrait');
      for (const s of slots) {
        if (state.cutlines) {
          doc.setDrawColor(190);
          doc.setLineWidth(0.2);
          doc.setLineDashPattern([1.5, 1.2], 0);
          doc.rect(s.cell.x, s.cell.y, s.cell.w, s.cell.h);
          doc.setLineDashPattern([], 0);
        }
        doc.addImage(jpegUrl(s.item, printSide(s)), 'JPEG', s.img.x, s.img.y, s.img.w, s.img.h, undefined, 'FAST');
        if (state.numbers) {
          doc.setFontSize(9);
          doc.setTextColor(110);
          doc.text(String(s.no), s.cell.x + 1.5, s.cell.y + 3.6);
        }
      }
    });
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const url = URL.createObjectURL(doc.output('blob'));
    const a = document.createElement('a');
    a.href = url;
    a.download = `receipt_A4_${stamp}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast(`PDF ${pages.length}쪽을 내려받았어요.`);
  } catch (err) {
    console.error(err);
    toast('PDF를 만들지 못했어요. 영수증 수를 줄여서 다시 해 보세요.');
  } finally {
    setBusy(null);
  }
}

function printSheets() {
  if (!state.items.length) return;
  const root = $('#print-root');
  const { page, pages } = layoutPages();
  root.replaceChildren(...pages.map((slots) => sheetElement(page, slots, printSide)));
  let style = document.getElementById('print-page-size');
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page-size';
    document.head.append(style);
  }
  style.textContent = `@page { size: A4 ${state.landscape ? 'landscape' : 'portrait'}; margin: 0; } .print-root .sheet { width: ${page.w}mm; height: ${page.h}mm; }`;
  const imgs = [...root.querySelectorAll('img')];
  Promise.all(imgs.map((im) => im.decode().catch(() => {}))).then(() => window.print());
}

/* ───────── 이벤트 ───────── */

$('#file-input').addEventListener('change', (e) => {
  addFiles(e.target.files);
  e.target.value = '';
});

const dz = $('#dropzone');
let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  dragDepth++;
  dz.classList.add('over');
});
document.addEventListener('dragleave', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  if (--dragDepth <= 0) { dragDepth = 0; dz.classList.remove('over'); }
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  dragDepth = 0;
  dz.classList.remove('over');
  addFiles(e.dataTransfer.files);
});
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length) {
    e.preventDefault();
    addFiles(files);
  }
});

listEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const i = Number(btn.closest('.item').dataset.index);
  const act = btn.dataset.act;
  if (act === 'select') {
    const id = state.items[i].id;
    select(state.selected === id ? null : id);
    return;
  }
  if (act === 'left') state.items = move(state.items, i, i - 1);
  if (act === 'right') state.items = move(state.items, i, i + 1);
  if (act === 'rotate') state.items[i].rotation = (state.items[i].rotation + 90) % 360;
  if (act === 'remove') state.items.splice(i, 1);
  render();
  // 버튼으로 옮긴 뒤에도 같은 영수증의 같은 버튼에 초점을 둔다
  const to = act === 'left' ? i - 1 : act === 'right' ? i + 1 : i;
  listEl.children[to]?.querySelector(`[data-act="${act}"]:not(:disabled)`)?.focus();
});

// 목록 안에서 끌어서 순서 바꾸기
let dragFrom = -1;
listEl.addEventListener('dragstart', (e) => {
  const li = e.target.closest('.item');
  if (!li) return;
  dragFrom = Number(li.dataset.index);
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragFrom));
});
listEl.addEventListener('dragend', () => {
  dragFrom = -1;
  listEl.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((n) => n.classList.remove('dragging', 'drop-before', 'drop-after'));
});
function dropTarget(e) {
  const li = e.target.closest('.item');
  if (!li) return null;
  const r = li.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  return { li, index: Number(li.dataset.index), after };
}
listEl.addEventListener('dragover', (e) => {
  if (dragFrom < 0) return;
  e.preventDefault();
  e.stopPropagation();
  const t = dropTarget(e);
  listEl.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  if (t) t.li.classList.add(t.after ? 'drop-after' : 'drop-before');
});
listEl.addEventListener('drop', (e) => {
  if (dragFrom < 0) return;
  e.preventDefault();
  e.stopPropagation();
  const t = dropTarget(e);
  if (t) {
    let to = t.index + (t.after ? 1 : 0);
    if (to > dragFrom) to--;
    state.items = move(state.items, dragFrom, to);
    render();
  }
  dragFrom = -1;
});

$('#clear-all').addEventListener('click', () => {
  if (!state.items.length) return;
  state.items = [];
  render();
  toast('모두 지웠어요.');
});

// 한 장에 넣을 개수
const perPageEl = $('#per-page');
const quickEl = $('#per-page-quick');
for (const n of PER_PAGE_OPTIONS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.dataset.per = n;
  b.innerHTML = `<b>${n}</b><span>개</span>`;
  b.setAttribute('aria-label', `한 장에 ${n}개`);
  perPageEl.append(b);
  quickEl.append(new Option(`${n}개`, String(n)));
}
function setPerPage(n) {
  state.perPage = n;
  syncSeg();
  renderPreview();
}
quickEl.addEventListener('change', () => setPerPage(Number(quickEl.value)));
function syncSeg() {
  perPageEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.per) === state.perPage)));
  document.querySelectorAll('[data-orient]').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.orient === 'landscape') === state.landscape)));
  $('#per-page-value').textContent = state.perPage;
  quickEl.value = String(state.perPage);
}
perPageEl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-per]');
  if (!b) return;
  setPerPage(Number(b.dataset.per));
});
document.querySelectorAll('[data-orient]').forEach((b) =>
  b.addEventListener('click', () => {
    state.landscape = b.dataset.orient === 'landscape';
    syncSeg();
    renderPreview();
  }),
);
for (const key of ['margin', 'gap']) {
  const input = $(`#${key}`);
  input.addEventListener('input', () => {
    state[key] = Number(input.value);
    $(`#${key}-out`).textContent = `${input.value}mm`;
    renderPreview();
  });
}
$('#trim').addEventListener('change', (e) => { state.trim = e.target.checked; render(); });
$('#cutlines').addEventListener('change', (e) => { state.cutlines = e.target.checked; renderPreview(); });
$('#numbers').addEventListener('change', (e) => { state.numbers = e.target.checked; renderPreview(); });

/* 크기: 모드 · 전체 % · 위치 · 선택한 영수증 % */

function select(id) {
  state.selected = id;
  listEl.querySelectorAll('.item').forEach((li) => {
    const on = state.items[Number(li.dataset.index)]?.id === id;
    li.classList.toggle('selected', on);
    li.querySelector('.item-main').setAttribute('aria-pressed', String(on));
  });
  pagesEl.querySelectorAll('img[data-id]').forEach((im) => im.classList.toggle('selected', Number(im.dataset.id) === id));
  syncSize();
  // 선택하면 왼쪽 패널 안에서만 '선택한 영수증만' 상자가 보이게 스크롤한다(페이지 전체는 그대로)
  const panel = $('.panel');
  const box = $('#item-size');
  if (id != null && panel.scrollHeight > panel.clientHeight) {
    const pr = panel.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const bottomGap = 70; // 아래쪽 내려받기 버튼에 가리지 않게
    if (br.bottom > pr.bottom - bottomGap) panel.scrollBy({ top: br.bottom - pr.bottom + bottomGap, behavior: 'smooth' });
    else if (br.top < pr.top) panel.scrollBy({ top: br.top - pr.top - 8, behavior: 'smooth' });
  }
}

/** 크기만 바뀌었을 때: 목록 썸네일은 그대로 두고 표시·미리보기만 다시 그린다 */
function refreshSizes() {
  listEl.querySelectorAll('.item').forEach((li) => {
    const item = state.items[Number(li.dataset.index)];
    if (item) li.querySelector('.item-size').textContent = sizeLabel(item);
  });
  syncSize();
  renderPreview();
}

const clampPct = (v) => Math.max(10, Math.min(scaleMax(), Math.round(Number(v) || 100)));

document.querySelectorAll('[data-size-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    state.sizeMode = b.dataset.sizeMode;
    refreshSizes();
  }),
);
document.querySelectorAll('[data-align]').forEach((b) =>
  b.addEventListener('click', () => {
    state.align = b.dataset.align;
    refreshSizes();
  }),
);
for (const id of ['#scale', '#scale-num']) {
  $(id).addEventListener(id === '#scale' ? 'input' : 'change', (e) => {
    state.scale = clampPct(e.target.value);
    refreshSizes();
  });
}
document.querySelectorAll('.scale-presets button').forEach((b) =>
  b.addEventListener('click', () => {
    state.scale = clampPct(b.dataset.scale);
    refreshSizes();
  }),
);
for (const id of ['#item-scale', '#item-scale-num']) {
  $(id).addEventListener(id === '#item-scale' ? 'input' : 'change', (e) => {
    const item = state.items.find((it) => it.id === state.selected);
    if (!item) return;
    item.scale = clampPct(e.target.value);
    refreshSizes();
  });
}
$('#item-scale-reset').addEventListener('click', () => {
  const item = state.items.find((it) => it.id === state.selected);
  if (!item) return;
  item.scale = null;
  refreshSizes();
});
$('#apply-all').addEventListener('click', () => {
  state.items.forEach((it) => { it.scale = null; });
  refreshSizes();
  toast('모든 영수증을 전체 크기 설정으로 맞췄어요.');
});
$('#item-size-close').addEventListener('click', () => select(null));

// 미리보기에서 영수증을 눌러 선택
pagesEl.addEventListener('click', (e) => {
  const im = e.target.closest('img[data-id]');
  if (!im) return;
  const id = Number(im.dataset.id);
  select(state.selected === id ? null : id);
});

// 미리보기 크게·작게
$('#zoom-out').addEventListener('click', () => { state.zoom = Math.max(0, state.zoom - 1); renderPreview(); });
$('#zoom-in').addEventListener('click', () => { state.zoom = Math.min(2, state.zoom + 1); renderPreview(); });

$('#download').addEventListener('click', downloadPdf);
$('#print').addEventListener('click', printSheets);
window.addEventListener('afterprint', () => $('#print-root').replaceChildren());

/* ───────── 알림·사용 방법 ───────── */

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
/** 올리기 칸 아래에 남는 안내(닫기 전까지 보인다) */
function setNotice(text) {
  $('#notice').hidden = !text;
  $('#notice-text').textContent = text ?? '';
}
$('#notice-close').addEventListener('click', () => setNotice(null));
function setBusy(text) {
  $('#busy').hidden = !text;
  if (text) $('#busy-text').textContent = text;
}

const guide = $('#guide');
$('#guide-toggle').addEventListener('click', () => guide.showModal());
$('#guide-close').addEventListener('click', () => guide.close());
guide.addEventListener('click', (e) => { if (e.target === guide) guide.close(); });
try {
  if (!localStorage.getItem('receipt-guide-seen')) {
    guide.showModal();
    localStorage.setItem('receipt-guide-seen', '1');
  }
} catch { /* 저장소를 못 쓰는 환경이면 그냥 넘어간다 */ }

syncSeg();
render();
