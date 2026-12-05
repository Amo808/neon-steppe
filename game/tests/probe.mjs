// Измерения поверх state: зазор колесо-рельеф, проникание в ящики, конечность чисел.
import { heightAt, OBSTACLES } from '../src/track.js';
import { WHEEL_R, TERRAIN_STEP, CHASSIS_POLY } from '../src/config.js';

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Расстояние от края колеса до рельефа (та же ломаная, что у planck), минус = колесо в земле
export function wheelClearance(cx, cy) {
  const g0 = Math.floor((cx - 1.5) / TERRAIN_STEP) * TERRAIN_STEP;
  let best = Infinity;
  for (let x = g0; x < cx + 1.5; x += TERRAIN_STEP) {
    best = Math.min(best, segDist(cx, cy, x, heightAt(x), x + TERRAIN_STEP, heightAt(x + TERRAIN_STEP)));
  }
  // колесо целиком под линией рельефа тоже ловим
  if (cy < heightAt(cx)) best = -best;
  return best - WHEEL_R;
}

function toLocal(px, py, ox, oy, a) {
  const c = Math.cos(a), s = Math.sin(a);
  const dx = px - ox, dy = py - oy;
  return [dx * c + dy * s, -dx * s + dy * c];
}

// Проникание глубже tol: колесо или вершина корпуса внутри ящика, вершина ящика внутри корпуса
export function crateViolations(s, tol = 0.05) {
  const out = [];
  OBSTACLES.forEach((ob, i) => {
    if (ob.kind !== 'crate' || s[`k${i}broken`]) return;
    const kx = s[`k${i}x`], ky = s[`k${i}y`], ka = s[`k${i}a`];
    const hw = ob.w / 2, hh = ob.h / 2;
    if (Math.abs(kx - s.x) > 6) return;
    for (const [wx, wy] of [[s.w1x, s.w1y], [s.w2x, s.w2y]]) {
      const [lx, ly] = toLocal(wx, wy, kx, ky, ka);
      const qx = Math.max(Math.abs(lx) - hw, 0), qy = Math.max(Math.abs(ly) - hh, 0);
      const outside = Math.hypot(qx, qy);
      const inside = Math.min(0, Math.max(Math.abs(lx) - hw, Math.abs(ly) - hh));
      if (outside + inside < WHEEL_R - tol) out.push(`колесо в ящике ${i}`);
    }
    const cc = Math.cos(s.pitch), sn = Math.sin(s.pitch);
    for (const [px, py] of CHASSIS_POLY) {
      const wx = s.x + px * cc - py * sn, wy = s.y + px * sn + py * cc;
      const [lx, ly] = toLocal(wx, wy, kx, ky, ka);
      if (Math.abs(lx) < hw - tol && Math.abs(ly) < hh - tol) out.push(`корпус в ящике ${i}`);
    }
    const kc = Math.cos(ka), ks = Math.sin(ka);
    for (const [cx, cy] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
      const wx = kx + cx * kc - cy * ks, wy = ky + cx * ks + cy * kc;
      const [lx, ly] = toLocal(wx, wy, s.x, s.y, s.pitch);
      if (insidePoly(lx, ly, CHASSIS_POLY, tol)) out.push(`ящик ${i} в корпусе`);
    }
  });
  return out;
}

function insidePoly(x, y, pts, tol) {
  // выпуклый многоугольник против часовой: точка внутри, если слева от всех рёбер с запасом tol
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const ex = bx - ax, ey = by - ay;
    const cross = (ex * (y - ay) - ey * (x - ax)) / Math.hypot(ex, ey);
    if (cross < tol) return false;
  }
  return true;
}

export function nonFinite(s) {
  return Object.entries(s).filter(([, v]) => typeof v === 'number' && !Number.isFinite(v)).map(([k]) => k);
}
