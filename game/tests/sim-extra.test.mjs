import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step } from '../src/sim.js';
import { heightAt, slopeAt, OBSTACLES, GAPS } from '../src/track.js';
import { FINISH_X, PALETTE } from '../src/config.js';

test('трасса: числа конечные, препятствия и расщелины в пределах трассы', () => {
  for (let x = 0; x <= FINISH_X + 50; x += 0.5) {
    assert.ok(Number.isFinite(heightAt(x)) && Number.isFinite(slopeAt(x)), `x=${x}`);
  }
  assert.ok(OBSTACLES.length > 0 && GAPS.length > 0);
  for (const o of OBSTACLES) assert.ok(o.x > 0 && o.x < FINISH_X && o.w > 0 && o.h > 0 && typeof o.kind === 'string');
  for (const g of GAPS) assert.ok(g.x0 < g.x1);
  assert.equal(PALETTE.sky, '#0b0714');
});

test('после JSON-копии мир собирается заново и заезд продолжается', () => {
  const a = createRun({ upgrades: { engine: 1 } });
  for (let i = 0; i < 600; i++) step(a, { gas: true, brake: false });
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 0; i < 120; i++) { step(a, { gas: true, brake: false }); step(b, { gas: true, brake: false }); }
  // копия без истории контактов идёт близко, но не бит в бит
  assert.equal(b.status, 'running');
  assert.ok(Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 1, `${a.x} ${b.x}`);
});

test('дистанция назад не уменьшается', () => {
  const s = createRun({ upgrades: {} });
  for (let i = 0; i < 300; i++) step(s, { gas: true, brake: false });
  const d = s.distance;
  for (let i = 0; i < 300; i++) step(s, { gas: false, brake: true });
  assert.ok(s.distance >= d);
});
