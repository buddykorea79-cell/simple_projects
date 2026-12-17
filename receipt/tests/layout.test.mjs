import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cells, fit, paginate, move, gridFor, contentBox, PER_PAGE_OPTIONS } from '../layout.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('칸 수는 한 장에 넣을 개수와 같다', () => {
  for (const n of PER_PAGE_OPTIONS) {
    assert.equal(cells({ perPage: n }).length, n);
    assert.equal(cells({ perPage: n, landscape: true }).length, n);
  }
});

test('칸은 여백 안에 들어가고 서로 겹치지 않는다', () => {
  const cs = cells({ perPage: 4, margin: 10, gap: 6 });
  close(cs[0].x, 10);
  close(cs[0].y, 10);
  close(cs[1].x + cs[1].w, 200);
  close(cs[3].y + cs[3].h, 287);
  close(cs[1].x - (cs[0].x + cs[0].w), 6);
});

test('가로 용지에서는 길쭉한 배치를 눕힌다', () => {
  assert.deepEqual(gridFor(2, false), { cols: 1, rows: 2 });
  assert.deepEqual(gridFor(2, true), { cols: 2, rows: 1 });
  assert.deepEqual(gridFor(3, true), { cols: 3, rows: 1 });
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
