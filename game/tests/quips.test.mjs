import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUIPS, createQuips } from '../src/quips.js';

function base(over = {}) {
  return {
    time: 0, status: 'running', cargoKept: 4, cargoTotal: 4, landings: 0, curAir: 0, av: 0,
    onGround: 1, coins: 0, fuel: 100, fuelMax: 100, speed: 10, wind: 0, ...over,
  };
}

// Прогон: старт, езда, финиш с заданным числом целых предметов груза.
function finishWith(kept, total = 4) {
  const q = createQuips();
  q.update(base({ cargoTotal: total, cargoKept: total }), 0);
  q.update(base({ time: 1, cargoTotal: total, cargoKept: kept }), 10);
  return q.update(base({ time: 2, status: 'finished', cargoTotal: total, cargoKept: kept }), 20);
}

test('finishFull: 3 фразы, первая про юрту', () => {
  assert.equal(QUIPS.finishFull.length, 3);
  assert.equal(QUIPS.finishFull[0], 'Юрта цела! Апа будет довольна');
});

test('финиш с целым грузом: реплика finishFull', () => {
  const r = finishWith(4);
  assert.equal(r.kind, 'finishFull');
  assert.ok(QUIPS.finishFull.includes(r.text));
});

test('финиш с потерей груза: обычная реплика finish', () => {
  for (const kept of [0, 1, 3]) {
    const r = finishWith(kept);
    assert.equal(r.kind, 'finish', `cargoKept=${kept}`);
    assert.ok(QUIPS.finish.includes(r.text));
  }
});

test('не финиш: finishFull не показывается', () => {
  const q = createQuips();
  q.update(base(), 0);
  const r = q.update(base({ time: 1, status: 'crashed' }), 10);
  assert.equal(r.kind, 'crash');
});
