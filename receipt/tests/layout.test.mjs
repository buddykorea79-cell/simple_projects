import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cells, fit, place, paginate, move, gridFor, contentBox, medianAspect, PER_PAGE_OPTIONS } from '../layout.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('칸은 한 장에 넣을 개수 이상이고, 통째로 빈 줄은 없다', () => {
  for (const n of PER_PAGE_OPTIONS) {
    for (const landscape of [false, true]) {
      for (const aspect of [0.3, 0.7, 1.5]) {
        const { cols, rows } = gridFor(n, { landscape, aspect });
        assert.ok(cols * rows >= n, `${n}: ${cols}x${rows}`);
        assert.ok(cols * (rows - 1) < n, `${n}: ${cols}x${rows} 빈 줄`);
        assert.equal(cells({ perPage: n, landscape, aspect }).length, n);
      }
    }
  }
});

test('칸은 여백 안에 들어가고 서로 겹치지 않는다', () => {
  const cs = cells({ perPage: 4, margin: 10, gap: 6, aspect: 0.7 });
  close(cs[0].x, 10);
  close(cs[0].y, 10);
  close(cs[1].x + cs[1].w, 200);
  close(cs[3].y + cs[3].h, 287);
  close(cs[1].x - (cs[0].x + cs[0].w), 6);
});

test('영수증 모양에 맞춰 배치를 고른다', () => {
  // 세로로 긴 영수증 2장은 세로 A4 에 나란히
  assert.deepEqual(gridFor(2, { aspect: 0.4 }), { cols: 2, rows: 1 });
  // 가로로 긴 영수증 2장은 위아래로
  assert.deepEqual(gridFor(2, { aspect: 1.6 }), { cols: 1, rows: 2 });
  // 세로로 긴 영수증 3장은 한 줄에 3개
  assert.deepEqual(gridFor(3, { aspect: 0.35 }), { cols: 3, rows: 1 });
  assert.deepEqual(gridFor(1, {}), { cols: 1, rows: 1 });
});

test('덜 찬 마지막 줄은 가운데로 모은다', () => {
  const cs = cells({ perPage: 3, aspect: 0.6 }); // 2열 × 2줄
  assert.equal(cs.length, 3);
  close(cs[2].x + cs[2].w / 2, 105);
});

test('medianAspect', () => {
  assert.equal(medianAspect([]), 0.5);
  close(medianAspect([{ w: 1, h: 2 }, { w: 3, h: 1 }, { w: 1, h: 1 }]), 1);
});

test('fit 은 비율을 지키며 칸 가운데에 넣는다', () => {
  const r = fit(100, 300, { x: 0, y: 0, w: 90, h: 90 });
  close(r.h, 90);
  close(r.w, 30);
  close(r.x, 30);
  close(r.y, 0);
});

test('paginate 는 개수대로 나눈다', () => {
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(paginate([], 4), []);
});

test('move 는 순서를 바꾼 새 배열을 돌려준다', () => {
  const a = ['a', 'b', 'c', 'd'];
  assert.deepEqual(move(a, 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(move(a, 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(move(a, 1, -1), ['b', 'a', 'c', 'd']);
  assert.deepEqual(a, ['a', 'b', 'c', 'd']);
});

test('contentBox 는 흰 여백을 뺀 영역을 찾는다', () => {
  const w = 20, h = 10;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 2; y <= 5; y++) for (let x = 4; x <= 9; x++) {
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 0;
  }
  assert.deepEqual(contentBox(data, w, h), { x: 4, y: 2, w: 6, h: 4 });
  assert.equal(contentBox(new Uint8ClampedArray(w * h * 4).fill(255), w, h), null);
});

test('place: 맞추기 모드는 % 만큼 줄이고 비율을 지킨다', () => {
  const cell = { x: 0, y: 0, w: 100, h: 100 };
  const r = place(200, 400, cell, { mode: 'fit', scale: 50 });
  close(r.h, 50);
  close(r.w, 25);
  close(r.y, 25);
  assert.equal(r.clamped, false);
  const big = place(200, 400, cell, { mode: 'fit', scale: 150 });
  close(big.h, 100);
  assert.equal(big.clamped, true);
});

test('place: 원본 크기 모드는 실제 mm 크기를 쓰고, 칸보다 크면 칸에 맞춘다', () => {
  const cell = { x: 0, y: 0, w: 100, h: 200 };
  const r = place(400, 800, cell, { mode: 'original', mmPerPx: 0.1 });
  close(r.w, 40);
  close(r.h, 80);
  const half = place(400, 800, cell, { mode: 'original', mmPerPx: 0.1, scale: 50 });
  close(half.w, 20);
  const over = place(400, 800, cell, { mode: 'original', mmPerPx: 1 });
  close(over.h, 200);
  assert.equal(over.clamped, true);
  const top = place(400, 800, cell, { mode: 'original', mmPerPx: 0.1, align: 'top' });
  close(top.y, 0);
});
