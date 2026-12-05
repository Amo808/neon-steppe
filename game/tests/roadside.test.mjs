import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/config.js';
import { heightAt, GAPS, OBSTACLES } from '../src/track.js';
import { roadsidePlan, drawMilepost, drawWarningSign, SIGN_BEFORE } from '../src/art/roadside.js';

const plan = roadsidePlan({ startX: C.START_X, finishX: C.FINISH_X, ramps: C.RAMPS, gaps: GAPS, obstacles: OBSTACLES });
const inGap = (x) => GAPS.some((g) => x > g.x0 && x < g.x1);
const inRamp = (x) => C.RAMPS.some((r) => x > r.x && x < r.x + r.len + r.drop);

test('столбы: 100, 200, ... 1400 м, по одному, на твёрдой земле рядом со своей отметкой', () => {
  assert.deepEqual(plan.posts.map((p) => p.d), Array.from({ length: 14 }, (_, i) => (i + 1) * 100));
  for (const p of plan.posts) {
    assert.ok(Number.isFinite(heightAt(p.x)), `высота у столба ${p.d}`);
    assert.ok(!inGap(p.x) && !inRamp(p.x), `столб ${p.d} в провале или на трамплине (x=${p.x})`);
    assert.ok(Math.abs(p.x - (C.START_X + p.d)) <= 10, `столб ${p.d} далеко от отметки: x=${p.x}`);
  }
});

test('знаки ҚАУІП: по одному на трамплин, за 15-30 м до него, не в провале и не на ящике', () => {
  assert.equal(plan.signs.length, C.RAMPS.length);
  C.RAMPS.forEach((r, i) => {
    const s = plan.signs[i];
    const d = r.x - s.x;
    assert.ok(d >= SIGN_BEFORE.min && d <= SIGN_BEFORE.max, `знак ${i}: ${d} м до трамплина`);
    assert.ok(Number.isFinite(heightAt(s.x)) && !inGap(s.x) && !inRamp(s.x));
    for (const o of OBSTACLES) assert.ok(Math.abs(s.x - o.x) >= o.w / 2 + 1.2, `знак ${i} на препятствии`);
  });
});

test('расстановка детерминирована', () => {
  const again = roadsidePlan({ startX: C.START_X, finishX: C.FINISH_X, ramps: C.RAMPS, gaps: GAPS, obstacles: OBSTACLES });
  assert.deepEqual(again, plan);
});

test('рисование столба и знака не падает на заглушке canvas и пишет нужный текст', () => {
  const texts = [];
  const ctx = new Proxy({ texts }, {
    get(target, k) {
      if (k === 'measureText') return (s) => ({ width: s.length * 7 });
      if (k === 'fillText') return (s) => texts.push(s);
      if (k === 'getContext') return () => ctx;
      if (k in target) return target[k];
      return () => ({ addColorStop() {} });
    },
    set(target, k, v) { target[k] = v; return true; },
  });
  const had = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = class { getContext() { return ctx; } };
  try {
    drawMilepost(ctx, { x: 100, y: 300, h: 50, label: '300 м' }, 1.2);
    drawWarningSign(ctx, { x: 200, y: 300, size: 30 }, 1.2);
  } finally {
    if (had === undefined) delete globalThis.OffscreenCanvas; else globalThis.OffscreenCanvas = had;
  }
  assert.ok(texts.includes('300 м'));
  assert.ok(texts.includes('ҚАУІП'));
});
