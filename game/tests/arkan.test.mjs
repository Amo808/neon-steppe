// Аркан: зацеп у точки, раскачка, отпускание и перелёт через первую яму.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step } from '../src/sim.js';
import { ANCHORS, anchorInReach, GAPS } from '../src/track.js';

const press = (s, extra = {}) => step(s, { gas: true, arkan: true, ...extra });

function driveToDrone(s) {
  for (let i = 0; i < 60 * 40 && s.status === 'running'; i++) {
    const a = anchorInReach(s.x, s.y);
    if (a >= 0 && ANCHORS[a].kind === 'drone') return a;
    step(s, { gas: true });
  }
  return -1;
}

test('точки зацепа: дрон над каждой ямой, все выше земли', () => {
  for (const g of GAPS) assert.ok(ANCHORS.some((a) => a.kind === 'drone' && a.x > g.x0 && a.x < g.x1));
  assert.ok(ANCHORS.length >= GAPS.length + 4);
});

test('вдали от точек аркан ничего не делает', () => {
  const s = createRun({ upgrades: {} });
  press(s);
  assert.equal(s.ropeOn, 0);
  assert.equal(s.ropes, 0);
});

test('зацеп, удержание кнопки не отпускает, повторное нажатие отпускает', () => {
  const s = createRun({ upgrades: {} });
  const a = driveToDrone(s);
  assert.ok(a >= 0, 'доехали до дрона');
  press(s);
  assert.equal(s.ropeOn, 1);
  assert.equal(s.ropeI, a);
  for (let i = 0; i < 10; i++) press(s); // держим кнопку
  assert.equal(s.ropeOn, 1, 'удержание не отпускает');
  step(s, { gas: true });
  press(s);
  assert.equal(s.ropeOn, 0, 'второе нажатие отпускает');
  assert.equal(s.ropes, 1);
});

test('перелёт через первую яму на аркане: машина цела, груз на месте', () => {
  const s = createRun({ upgrades: {} });
  driveToDrone(s);
  press(s);
  step(s, { gas: true });
  let released = false;
  for (let i = 0; i < 60 * 6 && s.status === 'running'; i++) {
    const a = ANCHORS[s.ropeI];
    if (!released && s.ropeOn && s.x - a.x > 0.6 * s.ropeLen) { press(s); released = true; continue; }
    const air = released && !s.onGround;
    step(s, air ? { gas: s.pitch < -0.12, brake: s.pitch > 0.12 } : { gas: true });
    if (released && s.x > GAPS[0].x1 + 20 && s.onGround) break;
  }
  assert.ok(released, 'отпустили');
  assert.equal(s.status, 'running');
  assert.ok(s.x > GAPS[0].x1 + 20, `перелетели яму: x=${s.x.toFixed(1)}`);
  assert.equal(s.cargoKept, s.cargoTotal);
});

test('верёвка отпускается сама через ARKAN_MAX_TIME', () => {
  const s = createRun({ upgrades: {} });
  driveToDrone(s);
  press(s);
  for (let i = 0; i < 60 * 9 && s.status === 'running' && s.ropeOn; i++) step(s, {});
  assert.equal(s.ropeOn, 0);
});

test('состояние с верёвкой переживает JSON-копию', () => {
  const s = createRun({ upgrades: {} });
  driveToDrone(s);
  press(s);
  for (let i = 0; i < 20; i++) step(s, { gas: true });
  const c = JSON.parse(JSON.stringify(s));
  step(c, { gas: true });
  assert.equal(c.ropeOn, 1);
  assert.ok(Number.isFinite(c.x));
});

test('беркут: зацеп, несёт вперёд, сам отпускает и улетает, груз цел', async () => {
  const { hookTarget } = await import('../src/sim.js');
  const C = await import('../src/config.js');
  const s = createRun({ upgrades: { engine: 2, tank: 2, wheels: 1, straps: 2 } });
  let hookedAt = null, releasedAt = null, cargoAtHook = 0;
  for (let i = 0; i < 60 * 90 && s.status === 'running'; i++) {
    const h = hookTarget(s);
    let inp = { gas: true };
    if (!hookedAt && !s.ropeOn && h && h.eagle) inp.arkan = true;
    else if (!s.onGround && !s.ropeOn) inp = { gas: s.pitch < -0.12, brake: s.pitch > 0.12 };
    const was = s.ropeOn;
    step(s, inp);
    if (!hookedAt && s.ropeOn && s.ropeEagle) { hookedAt = s.x; cargoAtHook = s.cargoKept; }
    if (hookedAt && was && !s.ropeOn) { releasedAt = s.x; break; }
  }
  assert.ok(hookedAt, 'зацепились за беркута');
  assert.ok(releasedAt - hookedAt > 50, `пронёс ${(releasedAt - hookedAt).toFixed(0)} м`);
  assert.equal(s.e0st, 2, 'улетел');
  assert.equal(s.eagleRides, 1);
  assert.equal(s.cargoKept, cargoAtHook, 'груз в полёте не слетел');
  assert.ok(s.time > 0 && C.EAGLE_TIME > 0);
});
