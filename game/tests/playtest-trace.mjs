// Плейтест ботами: node game/tests/playtest-trace.mjs
// 5 политик × уровни 0 и 3, таблица того, что «почувствовал» бы игрок.
import { createRun, step, summarize } from '../src/sim.js';
import { RAMPS, FINISH_X } from '../src/config.js';
import { POLICIES } from './policies.mjs';
import { wheelClearance, crateViolations, nonFinite } from './probe.mjs';

export function trace(upgrades, policy, maxSeconds = 300) {
  const s = createRun({ upgrades });
  let vmax = 0, minGap = Infinity, crateBad = 0, bad = [];
  const lostAt = [];
  let kept = s.cargoKept;
  for (let i = 0; i < maxSeconds * 60 && s.status === 'running'; i++) {
    step(s, policy(s));
    vmax = Math.max(vmax, s.speed);
    minGap = Math.min(minGap, wheelClearance(s.w1x, s.w1y), wheelClearance(s.w2x, s.w2y));
    crateBad += crateViolations(s).length;
    const nf = nonFinite(s);
    if (nf.length) bad = nf;
    if (s.cargoKept < kept) { for (let k = s.cargoKept; k < kept; k++) lostAt.push(Math.round(s.x)); kept = s.cargoKept; }
  }
  return { s, sum: summarize(s), vmax, minGap, crateBad, bad, lostAt };
}

const END = { finished: 'финиш', out_of_fuel: 'бак пуст', crashed: 'авария', running: 'идёт' };
const WHY = { cabin: 'кабина о землю', flip: 'перевёрнут > 1 с', fuel: 'стоит без топлива', finish: '' };

function where(x) {
  for (let i = 0; i < RAMPS.length; i++) {
    const r = RAMPS[i];
    if (x > r.x - 5 && x < r.x + r.len + 40) return `за трамплином ${i + 1}`;
  }
  return x >= FINISH_X ? 'финиш' : 'степь';
}

const isMain = process.argv[1] && process.argv[1].split('\\').join('/').endsWith('playtest-trace.mjs');
if (isMain) {
  const rows = [];
  for (const L of [0, 3]) {
    const up = { engine: L, tank: L, wheels: L, straps: L };
    for (const [name, make] of Object.entries(POLICIES)) {
      const r = trace(up, make());
      const { s, sum } = r;
      rows.push({
        'ур.': L,
        'политика': name,
        'итог': END[s.status] ?? s.status,
        'дист, м': Math.floor(s.distance),
        'время, с': +s.time.toFixed(1),
        'макс км/ч': Math.round(r.vmax * 3.6),
        'прыжков': s.jumps,
        'макс полёт, с': +s.maxAir.toFixed(2),
        'груз': `${sum.cargoKept}/${sum.cargoTotal}`,
        'груз потерян на, м': r.lostAt.join(',') || '-',
        'ящиков': s.hitObstacles,
        'мин зазор, см': Math.round(r.minGap * 100),
        'в ящике': r.crateBad,
        'NaN': r.bad.length ? r.bad.join(',') : 0,
        'конец': `${Math.round(s.x)} м, ${where(s.x)}${WHY[s.endReason] ? ', ' + WHY[s.endReason] : ''}`,
        'награда': sum.reward,
      });
    }
  }
  console.table(rows);
}
