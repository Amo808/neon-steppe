// Управление в воздухе: газ = нос вверх, тормоз = нос вниз, мягкая стабилизация на слабых колёсах,
// предел угловой скорости. И первый трамплин учебный: новичок на нём не разбивается.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step, landingAngle, airStab, airSpinTarget, landingRisk } from '../src/sim.js';
import * as C from '../src/config.js';
import { Vec2 } from '../vendor/planck.mjs';
import { novice, careful, randomPlayer } from './policies.mjs';

const NONE = { gas: false, brake: false };
const GAS = { gas: true, brake: false };
const BRAKE = { gas: false, brake: true };

// Газ в пол до отрыва на первом трамплине, затем ещё 0.15 с в воздухе без ввода: управление уже включилось.
function airborne(upgrades) {
  const s = createRun({ upgrades });
  for (let i = 0; i < 60 * 60 && s.status === 'running'; i++) {
    if (s.x > C.RAMPS[0].x && s.curAir > 0.15) return s;
    step(s, s.curAir > 0 && s.x > C.RAMPS[0].x ? NONE : GAS);
  }
  throw new Error(`не взлетел: x=${s.x}, status=${s.status}`);
}

// «Чистый полёт»: та же машина в воздухе, но без тяжести и скорости, висит над одной точкой трассы.
// Так видно только управление: рельеф под машиной не меняется, приземления нет.
function hover(wheels) {
  const s = airborne({ engine: 3, wheels });
  const sim = s._sim;
  sim.world.setGravity(Vec2(0, 0));
  for (const b of [sim.chassis, ...sim.wheels, ...sim.cargo]) {
    const p = b.getPosition();
    b.setPosition(Vec2(p.x, p.y + 6)); // повыше над землёй
    b.setLinearVelocity(Vec2(0, 0));
    b.setAngularVelocity(0);
  }
  // колёса крутятся, как после разгона по земле: газ в воздухе не раскручивает их с нуля
  const spin = -(C.VMAX + C.VMAX_PER_ENGINE * s.engine) / C.WHEEL_R;
  for (const w of sim.wheels) w.setAngularVelocity(spin);
  return s;
}

function hold(s, input, seconds) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    step(s, input);
    assert.ok(!s.onGround && s.status === 'running', `успел приземлиться (x=${s.x.toFixed(1)}, t=${s.time.toFixed(2)})`);
  }
  return s;
}

test('в воздухе газ поднимает нос, тормоз опускает', () => {
  // на трассе: один и тот же прыжок, три варианта ввода
  for (const wheels of [0, 3]) {
    const p0 = airborne({ engine: 3, wheels }).pitch;
    const g = hold(airborne({ engine: 3, wheels }), GAS, 0.4).pitch;
    const n = hold(airborne({ engine: 3, wheels }), NONE, 0.4).pitch;
    const b = hold(airborne({ engine: 3, wheels }), BRAKE, 0.4).pitch;
    assert.ok(g > n + 0.1 && n > b + 0.1, `wheels ${wheels}: газ ${g.toFixed(2)}, без ввода ${n.toFixed(2)}, тормоз ${b.toFixed(2)}`);
    assert.ok(g > p0 && b < p0, `wheels ${wheels}: от ${p0.toFixed(2)} газ ${g.toFixed(2)}, тормоз ${b.toFixed(2)}`);
  }
  // в чистом полёте: газ крутит нос вверх (pitch растёт), тормоз вниз
  const s = hover(3);
  const a0 = s.pitch;
  hold(s, GAS, 0.5);
  assert.ok(s.pitch > a0 + 0.2, `газ: ${a0.toFixed(2)} -> ${s.pitch.toFixed(2)}`);
  const a1 = s.pitch;
  hold(s, BRAKE, 1.5); // сначала гасит вращение вверх, затем крутит вниз
  assert.ok(s.pitch < a1 - 0.2, `тормоз: ${a1.toFixed(2)} -> ${s.pitch.toFixed(2)}`);
});

test('wheels 0: без ввода корпус сам выравнивается к уклону', () => {
  for (const tilt of [GAS, BRAKE]) {
    const s = hover(0);
    hold(s, tilt, 1);
    const e0 = Math.abs(landingAngle(s));
    assert.ok(e0 > 0.3, `наклонили на ${e0.toFixed(2)} рад`);
    const errs = [];
    for (let k = 0; k < 12; k++) { hold(s, NONE, 0.25); errs.push(Math.abs(landingAngle(s))); }
    const log = `${tilt.gas ? 'нос вверх' : 'нос вниз'}: ${e0.toFixed(2)} -> ${errs.map((e) => e.toFixed(2)).join(' ')}`;
    // сначала вращение по инерции гаснет, потом отклонение уходит к нулю
    assert.ok(errs[11] < e0 * 0.4, log);
    for (let k = 3; k < 12 && errs[k - 1] > 0.1; k++) assert.ok(errs[k] <= errs[k - 1] + 0.005, `не уменьшается: ${log}`);
  }
});

test('угловая скорость в воздухе ограничена и подходит к целевой плавно', () => {
  // держим газ: скорость растёт монотонно к AIR_SPIN_TARGET и не перескакивает её
  const s = hover(3);
  let prev = s.av;
  for (let i = 0; i < 90; i++) {
    hold(s, GAS, 1 / 60);
    assert.ok(s.av <= C.AIR_SPIN_TARGET * 1.2, `av ${s.av.toFixed(3)}`);
    assert.ok(s.av >= prev - 0.01, `рывок назад: ${prev.toFixed(3)} -> ${s.av.toFixed(3)}`);
    prev = s.av;
  }
  assert.ok(s.av > C.AIR_SPIN_TARGET * 0.8, `за 1.5 с набрал ${s.av.toFixed(2)} из ${C.AIR_SPIN_TARGET}`);
  // боты на разных уровнях: в полёте (после включения управления) |av| не выше предела
  let worst = 0;
  for (const L of [0, 3]) {
    for (const pol of [novice, careful(), randomPlayer(7), randomPlayer(11)]) {
      const r = createRun({ upgrades: { engine: L, tank: L, wheels: L, straps: L } });
      for (let i = 0; i < 120 * 60 && r.status === 'running'; i++) {
        step(r, pol(r));
        if (r.curAir > C.AIR_MIN_TIME + 0.05) worst = Math.max(worst, Math.abs(r.av));
      }
    }
  }
  assert.ok(worst <= C.AIR_SPIN_LIMIT + 1e-9, `макс |av| в полёте ${worst.toFixed(2)} рад/с`);
});

test('wheels 3: стабилизации нет, полный контроль', () => {
  assert.equal(airStab(3), 0);
  assert.ok(airStab(0) > airStab(1) && airStab(1) > airStab(2) && airStab(2) > airStab(3));
  const fake = { wheels: 3, x: 300, pitch: 0.8 };
  assert.equal(airSpinTarget(fake, false, false), 0, 'без ввода цель = 0, корпус не тянет к уклону');
  assert.equal(airSpinTarget(fake, true, false), C.AIR_SPIN_TARGET);
  assert.equal(airSpinTarget(fake, false, true), -C.AIR_SPIN_TARGET);
  // в чистом полёте: наклон после отпускания остаётся (на wheels 0 уходит, см. тест выше)
  const s = hover(3);
  hold(s, BRAKE, 0.6);
  hold(s, NONE, 1.5); // вращение гаснет
  const e0 = landingAngle(s);
  hold(s, NONE, 1.5);
  assert.ok(Math.abs(e0) > 0.3, `наклон ${e0.toFixed(2)}`);
  // к уклону не тянет: отклонение не уменьшается (лёгкий клевок от трения колёс допустим)
  assert.ok(Math.abs(landingAngle(s)) >= Math.abs(e0) - 0.02, `наклон сам ушёл: ${e0.toFixed(2)} -> ${landingAngle(s).toFixed(2)}`);
  assert.ok(Math.abs(landingAngle(s) - e0) < 0.3, `разворот без ввода: ${e0.toFixed(2)} -> ${landingAngle(s).toFixed(2)}`);
});

test('новичок L0 (газ в пол) не разбивается на первых двух трамплинах', () => {
  const s = createRun({ upgrades: {} });
  const r2 = C.RAMPS[1];
  const past = r2.x + r2.len + r2.drop + 30;
  for (let i = 0; i < 120 * 60 && s.status === 'running' && s.x < past; i++) step(s, novice(s));
  assert.notEqual(s.status, 'crashed', `авария на x=${s.x.toFixed(0)} (${s.endReason})`);
  assert.ok(s.x >= past, `доехал до ${s.x.toFixed(0)} м`);
  assert.ok(s.jumps >= 2, `прыжков ${s.jumps}`);
});

test('первый трамплин пологий, индикатор приземления по порогам sim', () => {
  for (const r of C.RAMPS.slice(1)) assert.ok(C.RAMPS[0].h / C.RAMPS[0].len < r.h / r.len, 'первый положе остальных');
  assert.equal(landingRisk(0), 'safe');
  assert.equal(landingRisk(-C.LAND_SAFE_DOWN * 0.9), 'safe');
  assert.equal(landingRisk(-(C.LAND_SAFE_DOWN + C.LAND_CRASH_DOWN) / 2), 'edge');
  assert.equal(landingRisk(-C.LAND_CRASH_DOWN * 1.05), 'crash');
  assert.equal(landingRisk(C.LAND_CRASH_UP * 1.05), 'crash');
  assert.ok(C.LAND_SAFE_UP >= C.LAND_SAFE_DOWN, 'на заднее колесо садиться безопаснее');
});
