import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LabelPlacer } from '../src/lib/labelPlacer.ts';

const car = (d: number, x: number, y = 0) => ({ d, x, y, hw: 14 });

test('一瞬の接近ではラベルの位置が変わらない', () => {
  const p = new LabelPlacer();
  p.place([car(1, 0), car(2, 100)], 0, null);
  for (let t = 16; t < 400; t += 16) {
    const two = p.place([car(1, 0), car(2, 10)], t, null).find(l => l.d === 2)!;
    assert.deepEqual([two.x, two.y, two.alpha], [10, -18, 1]);
  }
});

test('重なりが続けば、重ならない位置へ滑らかに移る', () => {
  const p = new LabelPlacer();
  p.place([car(1, 0), car(2, 100)], 0, null);
  let prev = -18;
  let two = { x: 0, y: 0 };
  for (let t = 16; t < 3000; t += 16) {
    two = p.place([car(1, 0), car(2, 10)], t, null).find(l => l.d === 2)!;
    assert.ok(Math.abs(two.y - prev) < 8);
    prev = two.y;
  }
  assert.ok(Math.abs(two.y - 18) < 0.1);
});

test('選択中の車のラベルは混雑していても消えない', () => {
  const p = new LabelPlacer();
  const pack = Array.from({ length: 20 }, (_, i) => car(i + 1, (i % 5) * 6, Math.floor(i / 5) * 6));
  for (let t = 0; t < 3000; t += 16) {
    const shown = p.place(pack, t, 13).some(l => l.d === 13 && l.alpha > 0.5);
    assert.ok(shown || t < 200); // 最初の200msはフェードイン
  }
});
