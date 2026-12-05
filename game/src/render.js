// Отрисовка на canvas через арт-модуль src/art. Только читает состояние симуляции, ничего в нём не меняет.
// Камера, частицы, вспышки и тряска живут здесь и на логику не влияют.
import * as config from './config.js';
import * as track from './track.js';
import * as A from './art/index.js';
import { groundAngleAt, landingAngle, landingRisk, hookTarget, ropePoint } from './sim.js';
import { createQuips } from './quips.js';

const FINISH_X = config.FINISH_X ?? 1500;
const START_X = config.START_X ?? 0;
const OBSTACLES = track.OBSTACLES ?? [];
const ITEMS = track.ITEMS ?? [];
const ANCHORS = track.ANCHORS ?? [];
const EAGLES = config.EAGLES ?? [];
const CARGO = config.CARGO ?? [];
const STORM_X = config.STORM_X ?? 1200;
const heightAt = (x) => track.heightAt(x);
const ROADSIDE = A.roadsidePlan({
  startX: START_X, finishX: FINISH_X, ramps: config.RAMPS ?? [], gaps: track.GAPS ?? [], obstacles: OBSTACLES,
});
const FIRST_RAMP_X = config.RAMPS?.[0]?.x;
const LAND_ZONES = {
  safeUp: config.LAND_SAFE_UP, crashUp: config.LAND_CRASH_UP, safeDown: config.LAND_SAFE_DOWN, crashDown: config.LAND_CRASH_DOWN,
};
const slopeAt = (x) => (typeof track.slopeAt === 'function' ? track.slopeAt(x) : 0);

const G = A.CAR_GEOM;
const UPM = G.unitsPerMeter;     // единиц арта корпуса на метр физики
const CAR_SX = 0.3;              // машина в левой трети
const CAR_SY = 0.6;              // центр корпуса на этой доле высоты
const VIEW_METERS = 28;          // метров трассы по ширине: машина 4 м ≈ 150 px на 1024
const FONT = A.FONT;
const UI = {
  text: '#efe6f2', dim: '#a596ad', accent: '#2de2e6', warm: '#ffb347', danger: '#ff3d6e',
  plate: 'rgba(14,8,20,0.62)', line: 'rgba(45,226,230,0.28)',
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth01 = (v) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { w: 1, h: 1, dpr: 1 };
  const cam = { x: START_X, y: 0, ppm: 40, zoom: 1, lift: 0, ready: false };
  const quips = createQuips();
  let parts = A.createParticles(7);
  let lastTime = null;
  let fx = null; // следы прошлого кадра для событий: приземление, удар, газ
  let hudFx = null; // всплески HUD: подбор монет и канистр (только у рендера, в state не пишется)
  const storm = { level: 0, push: 0 }; // сглаженная плотность бури (только у рендера)

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    view.w = w; view.h = h; view.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }

  function resetRun() {
    parts = A.createParticles(7);
    cam.ready = false;
    cam.zoom = 1;
    cam.lift = 0;
    fx = null;
    hudFx = null;
    storm.level = 0; storm.push = 0;
  }

  // Мир (м, y вверх) -> экран (px, y вниз)
  const sx = (x) => (x - cam.x) * cam.ppm + view.w * CAR_SX;
  const sy = (y) => view.h * CAR_SY - (y - cam.y) * cam.ppm;

  function scaleFor(w, h) {
    // ширина задаёт масштаб; на низком альбомном экране машина не мельче ~36 px/м
    return Math.max(w / VIEW_METERS, Math.min(36, h / 10, w / 16));
  }

  function updateCamera(state, dt) {
    const ppm0 = scaleFor(view.w, view.h);
    cam.ppm0 = ppm0;
    cam.ppm = ppm0 * cam.zoom;
    const vx = state ? state.vx || 0 : 0;
    const tx = (state ? state.x : START_X) + clamp(vx, -10, 40) * 0.17;
    let ty = state ? state.y : heightAt(START_X) + 1;
    // Рядом точка зацепа (дрон, опора, беркут) или висим: камера плавно поднимается и отъезжает, чтобы цель была в кадре.
    // Вес растёт непрерывно с приближением к цели и так же спадает после неё, сглаживается по времени: без рывков фона.
    if (state) {
      let fp = state.ropeOn ? ropePoint(state) : null;
      let wgt = fp ? 1 : 0;
      if (!fp) {
        for (const a of focusCandidates(state)) {
          const dx = a.x - state.x;
          const k = smooth01((26 - dx) / 12) * smooth01((dx + 8) / 8);
          if (k > wgt) { wgt = k; fp = a; }
        }
      }
      let liftT = 0, zoomT = 1;
      if (fp && wgt > 0) {
        const rise = clamp(fp.y - (heightAt(state.x) + 1), 0, 14);
        const room = Math.max(0, (0.7 - CAR_SY) * view.h / ppm0);
        liftT = wgt * Math.min(rise * 0.5, 7, room);
        const need = (rise + 1.6) * ppm0;
        zoomT = 1 - wgt * (1 - clamp((view.h * 0.7 - 70) / need, 0.5, 1));
      }
      const kz = dt > 0 && dt < 0.2 ? 1 - Math.exp(-dt * 1.8) : 1;
      cam.lift += (liftT - cam.lift) * kz;
      cam.zoom += (zoomT - cam.zoom) * kz;
      cam.ppm = ppm0 * cam.zoom;
      ty += cam.lift;
    }
    const px = cam.x, py = cam.y;
    if (!cam.ready || dt <= 0 || dt > 0.2 || cam.ref !== state) {
      cam.ref = state;
      cam.x = tx; cam.y = ty; cam.ready = true;
    } else {
      cam.x += (tx - cam.x) * (1 - Math.exp(-dt * 6));
      cam.y += (ty - cam.y) * (1 - Math.exp(-dt * 3.5));
    }
    return { dx: (cam.x - px) * cam.ppm, dy: (cam.y - py) * cam.ppm };
  }

  // ------------------------------------------------------------ мир
  function drawWorld(state, input, time) {
    const { w, h } = view;
    const ppm = cam.ppm;
    const scale = ppm / UPM;
    const camLeftPx = cam.x * ppm - w * CAR_SX;

    A.drawSky(ctx, w, h, time);
    // параллакс: лёгкий вертикальный сдвиг за камерой (дальше = меньше); снизу добиваем цветом слоя
    const pdy = clamp((cam.y - 1) * (cam.ppm0 || ppm) * 0.12, -h * 0.07, h * 0.07);
    ctx.save();
    ctx.translate(0, pdy);
    // фон сдвигается по обычному масштабу: отъезд камеры у аркана не прокручивает горы
    A.drawParallax(ctx, cam.x * (cam.ppm0 || ppm) - w * CAR_SX, w, h, time);
    ctx.restore();
    if (pdy < 0) { ctx.fillStyle = '#170a1b'; ctx.fillRect(0, h + pdy - 1, w, -pdy + 2); }

    const fxs = sx(FINISH_X);
    if (fxs > -260 && fxs < w + 260) A.drawFinishArch(ctx, fxs, sy(heightAt(FINISH_X)), Math.max(0.75, scale), time);

    const toWorld = (xs) => cam.x + (xs - w * CAR_SX) / ppm;
    // узор земли тоже по обычному масштабу, иначе при отъезде камеры камни и трава проносятся по экрану
    A.drawGround(ctx, (xs) => sy(heightAt(toWorld(xs))), cam.x * (cam.ppm0 || ppm) - w * CAR_SX, w, h, time);
    drawMarkers(time);
    drawObstacles(state, time);
    drawItems(state, time);
    drawAnchors(state, time);
    if (!state) return;

    // упавший груз за машиной
    for (let i = 0; i < CARGO.length; i++) if (state[`c${i}lost`]) drawCargoItem(state, i, scale, true, time);
    const car = carView(state, input, scale);
    A.drawCar(ctx, car, time);
    for (let i = 0; i < CARGO.length; i++) if (!state[`c${i}lost`]) drawCargoItem(state, i, scale, false, time);
    const rp = state.ropeOn ? ropePoint(state) : null;
    if (rp) A.drawRope(ctx, sx(rp.x), sy(rp.y), car.x, car.y, ppm, time);
    drawEagles(state, time);
    return car;
  }

  // Цели, к которым камера подстраивается: точки зацепа и кружащие беркуты
  function focusCandidates(state) {
    const out = ANCHORS.filter((a) => a.x > state.x - 8 && a.x < state.x + 26);
    for (let i = 0; i < EAGLES.length; i++) {
      if (state[`e${i}st`] !== 0) continue;
      const x = state[`e${i}x`];
      if (x > state.x - 8 && x < state.x + 26) out.push({ x, y: state[`e${i}y`] });
    }
    return out;
  }

  // Беркуты: из состояния заезда (кружит, несёт, улетает); на стартовом экране кружат по времени
  function drawEagles(state, time) {
    const { w } = view;
    const live = state && state.status === 'running';
    const h = live && !state.ropeOn ? hookTarget(state) : null;
    for (let i = 0; i < EAGLES.length; i++) {
      const p = state && Number.isFinite(state[`e${i}x`]) ? { x: state[`e${i}x`], y: state[`e${i}y`] } : track.eagleIdlePos(i, time);
      const x = sx(p.x);
      if (x < -200 || x > w + 200) continue;
      A.drawEagle(ctx, {
        x, y: sy(p.y), size: cam.ppm * 1.1, phase: i * 1.7,
        ready: !!(h && h.eagle && h.i === i), carrying: !!(state && state[`e${i}st`] === 1),
      }, time);
    }
  }

  // Точки зацепа аркана: дроны над ямами, опоры ЛЭП. Кольцо горит, когда до точки можно дотянуться.
  function drawAnchors(state, time) {
    const { w } = view;
    const live = state && state.status === 'running';
    const h = live && !state.ropeOn ? hookTarget(state) : null;
    const ready = h && !h.eagle ? h.i : -1;
    for (let i = 0; i < ANCHORS.length; i++) {
      const a = ANCHORS[i];
      const x = sx(a.x);
      if (x < -120 || x > w + 120) continue;
      A.drawAnchor(ctx, {
        x, y: sy(a.y), groundY: sy(heightAt(a.x)), kind: a.kind, size: cam.ppm,
        ready: i === ready, active: !!(live && state.ropeOn && !state.ropeEagle && state.ropeI === i),
      }, time);
    }
  }

  // Километровые столбы (каждые 100 м) и знаки «ҚАУІП» перед трамплинами; за машиной, под HUD
  function drawMarkers(time) {
    const { w } = view;
    const ppm = cam.ppm;
    const x0 = cam.x - (w * CAR_SX) / ppm - 3;
    const x1 = x0 + w / ppm + 6;
    for (const p of ROADSIDE.posts) {
      if (p.x < x0 || p.x > x1) continue;
      A.drawMilepost(ctx, { x: sx(p.x), y: sy(heightAt(p.x)), h: ppm * 1.4, label: `${p.d} м` }, time);
    }
    for (const s of ROADSIDE.signs) {
      if (s.x < x0 || s.x > x1) continue;
      // перед первым (учебным) трамплином вместо «ҚАУІП» щит «Держи нос ровно»
      if (s.rampX === FIRST_RAMP_X) A.drawTutorialSign(ctx, { x: sx(s.x), y: sy(heightAt(s.x)), size: ppm * 1.7 }, time);
      else A.drawWarningSign(ctx, { x: sx(s.x), y: sy(heightAt(s.x)), size: ppm * 0.85 }, time);
    }
  }

  function drawObstacles(state, time) {
    const ppm = cam.ppm;
    const left = cam.x - (view.w * CAR_SX) / ppm - 4;
    const right = left + view.w / ppm + 8;
    OBSTACLES.forEach((ob, i) => {
      if (ob.x < left - 4 || ob.x > right + 4) return;
      if (ob.kind === 'wreck') {
        A.drawWreck(ctx, {
          x: sx(ob.x), y: sy(heightAt(ob.x) - 0.06), w: ob.w * ppm, h: ob.h * ppm, angle: -Math.atan(slopeAt(ob.x)),
        }, time);
        return;
      }
      const has = state && Number.isFinite(state[`k${i}x`]) && (state[`k${i}x`] !== 0 || state[`k${i}y`] !== 0);
      const s = ob.w * ppm;
      if (has && state[`k${i}broken`]) {
        const x = state[`k${i}x`];
        A.drawCrate(ctx, { x: sx(x), y: sy(heightAt(x)) - s * 0.3, w: s, h: s, angle: -Math.atan(slopeAt(x)), broken: true }, time);
      } else if (has) {
        A.drawCrate(ctx, { x: sx(state[`k${i}x`]), y: sy(state[`k${i}y`]), w: s, h: s, angle: -(state[`k${i}a`] || 0) }, time);
      } else {
        const base = heightAt(ob.x);
        A.drawCrate(ctx, { x: sx(ob.x), y: sy(base) - s / 2, w: s, h: s, angle: -Math.atan(slopeAt(ob.x)) }, time);
      }
    });
  }

  // Монеты и канистры; подобранные (state.i<n>taken) не рисуются
  function drawItems(state, time) {
    const ppm = cam.ppm;
    const left = cam.x - (view.w * CAR_SX) / ppm - 2;
    const right = left + view.w / ppm + 4;
    for (let i = 0; i < ITEMS.length; i++) {
      const it = ITEMS[i];
      if (it.x < left) continue;
      if (it.x > right) break;
      if (state && state[`i${i}taken`]) continue;
      if (it.kind === 'coin') {
        A.drawCoin(ctx, { x: sx(it.x), y: sy(it.y), r: ppm * 0.3, phase: it.x * 0.7 }, time);
      } else {
        A.drawFuelCan(ctx, { x: sx(it.x), y: sy(it.y), size: ppm * 0.6, angle: -Math.atan(slopeAt(it.x)) }, time);
      }
    }
  }

  function carView(state, input, scale) {
    const wheel = (k, mountX) => {
      const x = state[`w${k}x`], y = state[`w${k}y`];
      if (Number.isFinite(x) && (x !== 0 || y !== 0)) return { x: sx(x), y: sy(y), a: -(state[`w${k}a`] || 0) };
      const p = A.carToScreen({ x: sx(state.x), y: sy(state.y), angle: -(state.pitch || 0), scale }, mountX, G.axleY);
      return { x: p.x, y: p.y, a: 0 };
    };
    return {
      x: sx(state.x), y: sy(state.y), angle: -(state.pitch || 0), scale,
      w1: wheel(1, G.axleRear), w2: wheel(2, G.axleFront),
      gas: !!(input && input.gas && state.fuel > 0), brake: !!(input && input.brake),
    };
  }

  function drawCargoItem(state, i, scale, lost, time) {
    const x = state[`c${i}x`], y = state[`c${i}y`];
    if (!Number.isFinite(x) || (x === 0 && y === 0)) return;
    const X = sx(x), Y = sy(y);
    if (X < -80 || X > view.w + 80 || Y > view.h + 80) return;
    const it = CARGO[i];
    let a = state[`c${i}a`] || 0;
    // рулон войлока в физике круг: его собственный угол ничего не значит, рулон лежит вдоль опоры
    if (it.kind === 'felt') {
      if (!lost) a = state.pitch || 0;
      else if (y - heightAt(x) < (it.r || 0.2) + 0.25) a = Math.atan(slopeAt(x));
    }
    A.drawCargo(ctx, it.kind, { x: X, y: Y, angle: -a, scale, lost, fit: true }, time);
  }

  // ------------------------------------------------------------ эффекты
  function updateFx(state, input, car, dt, shift) {
    A.shiftParticles(parts, -shift.dx, shift.dy);
    let flash = fx ? fx.flash : 0;
    let shake = fx ? fx.shake : 0;
    if (state && car && fx && fx.state === state && dt > 0) {
      const R = G.wheelR * car.scale;
      const vpx = (state.vx || 0) * cam.ppm;
      // пыль из-под заднего колеса: на газу всегда, накатом на скорости через кадр
      if (state.onGround && Math.abs(state.vx || 0) > 0.8) {
        fx.n = (fx.n || 0) + 1;
        if ((input && input.gas && state.fuel > 0) || (Math.abs(state.vx) > 6 && fx.n % 2 === 0)) {
          A.emitDust(parts, car.w1.x - R * 0.5, car.w1.y + R, vpx);
        }
      }
      // удар о препятствие: искры от отбойника
      if (state.hitObstacles > fx.hits) {
        const p = A.carToScreen(car, 88, 2);
        A.emitSparks(parts, p.x, p.y, 20);
        flash = Math.max(flash, 0.22);
        shake = Math.max(shake, 4);
      }
      // приземление после полёта
      if (fx.air > 0.3 && state.onGround) {
        const power = clamp(Math.max(-fx.vy / 11, fx.air / 1.6), 0.25, 1);
        A.emitLanding(parts, (car.w1.x + car.w2.x) / 2, Math.max(car.w1.y, car.w2.y) + R, power);
        if (power > 0.55) { flash = Math.max(flash, power * 0.7); shake = Math.max(shake, power * 9); }
      }
    }
    if (dt > 0) A.updateParticles(parts, Math.min(dt, 0.05));
    flash = Math.max(0, flash - dt * 2.6);
    shake = Math.max(0, shake - dt * 30);
    fx = state
      ? { state, hits: state.hitObstacles || 0, air: state.curAir || 0, vy: state.vy || 0, flash, shake, n: fx?.n || 0 }
      : null;
    return { flash, shake };
  }

  // ------------------------------------------------------------ HUD
  function plate(x, y, w, h) {
    ctx.fillStyle = UI.plate;
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = UI.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Следит за state.coins и state.canisters между кадрами: рост = момент подбора для вспышки
  function updateHudFx(state, time) {
    const coins = state.coins || 0, cans = state.canisters || 0;
    if (!hudFx || hudFx.state !== state || coins < hudFx.coins || cans < hudFx.cans) {
      hudFx = { state, coins, cans, coinT: -99, coinN: 0, canT: -99 };
      return hudFx;
    }
    if (coins > hudFx.coins) {
      // подборы подряд копятся в одну надпись «+N»
      hudFx.coinN = (time - hudFx.coinT < 0.9 ? hudFx.coinN : 0) + (coins - hudFx.coins);
      hudFx.coinT = time;
    }
    if (cans > hudFx.cans) hudFx.canT = time;
    hudFx.coins = coins;
    hudFx.cans = cans;
    return hudFx;
  }

  function drawHud(state, save, time) {
    const hf = updateHudFx(state, time);
    const { w } = view;
    const small = w < 700;
    const pad = 12;
    const top = pad;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // топливо + груз
    const lw = small ? 196 : 214;
    const lh = 64;
    plate(pad, top, lw, lh);
    const fuelK = state.fuelMax > 0 ? clamp(state.fuel / state.fuelMax, 0, 1) : 0;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = UI.dim;
    ctx.textAlign = 'left';
    ctx.fillText('ТОПЛИВО', pad + 12, top + 19);
    ctx.textAlign = 'right';
    ctx.fillStyle = fuelK < 0.15 ? UI.danger : UI.text;
    ctx.fillText(`${Math.round(fuelK * 100)}%`, pad + lw - 12, top + 19);
    const bx = pad + 12, by = top + 25, bw = lw - 24, bh = 8;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    roundRect(ctx, bx, by, bw, bh, 2); ctx.fill();
    const low = fuelK < 0.15;
    const col = low ? UI.danger : fuelK < 0.35 ? UI.warm : UI.accent;
    ctx.globalAlpha = low ? 0.55 + 0.45 * Math.abs(Math.sin(time * 5)) : 1;
    ctx.fillStyle = col;
    roundRect(ctx, bx, by, Math.max(0, bw * fuelK), bh, 2); ctx.fill();
    ctx.globalAlpha = 1;
    // канистра подобрана: янтарная вспышка вокруг полосы и «+20%»
    const ck = (time - hf.canT) / 1.1;
    if (ck >= 0 && ck < 1) {
      const a = 1 - ck;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = UI.warm;
      ctx.lineWidth = 2 + 3 * a;
      roundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 4); ctx.stroke();
      ctx.globalAlpha = a * 0.35;
      ctx.fillStyle = UI.warm;
      roundRect(ctx, pad, top, lw, lh, 6); ctx.fill();
      ctx.globalAlpha = a;
      ctx.font = `700 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = UI.warm;
      ctx.fillText(`+${Math.round(config.CANISTER_FUEL_SHARE * 100)}%`, pad + lw / 2, top + 19 - 4 * ck);
      ctx.restore();
    }
    // груз: иконки предметов, потерянные притушены
    ctx.textAlign = 'left';
    ctx.fillStyle = UI.dim;
    ctx.fillText('ГРУЗ', pad + 12, top + 53);
    const kept = Math.max(0, state.cargoKept ?? 0), total = state.cargoTotal ?? CARGO.length;
    let ix = pad + 50;
    for (let i = 0; i < CARGO.length; i++) {
      const lost = !!state[`c${i}lost`];
      const S = A.CARGO_SIZE[CARGO[i].kind];
      ctx.globalAlpha = lost ? 0.28 : 1;
      A.drawCargo(ctx, CARGO[i].kind, { x: ix + 9, y: top + 48, scale: 17 / Math.max(S.w, S.h) }, 0);
      if (lost) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = UI.danger; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(ix + 3, top + 54); ctx.lineTo(ix + 15, top + 42); ctx.stroke();
      }
      ix += 19;
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'right';
    ctx.fillStyle = kept === total ? UI.text : UI.warm;
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(`${kept}/${total}`, pad + lw - 12, top + 53);

    // монеты заезда, дистанция, скорость, деньги
    const rw = small ? 150 : 176;
    const rx = w - pad - rw;
    plate(rx, top, rw, lh);
    const coins = state.coins || 0;
    const pk = (time - hf.coinT) / 0.9; // 0..1 после подбора
    const pulse = pk >= 0 && pk < 1 ? 1 - pk : 0;
    const icx = rx + 20, icy = top + 22;
    A.drawCoin(ctx, { x: icx, y: icy, r: 8 * (1 + 0.3 * pulse), spin: false }, time);
    ctx.save();
    ctx.translate(rx + 33, top + 29);
    const cs = 1 + 0.35 * pulse;
    ctx.scale(cs, cs);
    ctx.textAlign = 'left';
    ctx.fillStyle = UI.accent;
    ctx.font = `700 ${small ? 18 : 20}px ${FONT}`;
    ctx.fillText(String(coins), 0, 0);
    ctx.restore();
    if (pulse > 0) {
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.textAlign = 'center';
      ctx.fillStyle = UI.accent;
      ctx.font = `700 16px ${FONT}`;
      ctx.fillText(`+${hf.coinN}`, icx + 6, top + lh + 22 - 12 * pk);
      ctx.restore();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = UI.text;
    ctx.font = `700 ${small ? 24 : 28}px ${FONT}`;
    ctx.fillText(`${Math.floor(state.distance || 0)} м`, rx + rw - 12, top + 30);
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = UI.dim;
    ctx.fillText(`${Math.round((state.speed ?? Math.hypot(state.vx || 0, state.vy || 0)) * 3.6)} км/ч`, rx + rw - 12, top + 52);
    ctx.textAlign = 'left';
    ctx.fillStyle = UI.warm;
    ctx.fillText(`${save?.money ?? 0} ₸`, rx + 12, top + 52);

    // прогресс до финиша с рекордом
    const gap = 14;
    let px = pad + lw + gap, pw = rx - gap - px, py = top + 30;
    if (pw < 150) { px = pad; pw = w - pad * 2; py = top + lh + 16; }
    const span = FINISH_X - START_X;
    const prog = clamp((state.x - START_X) / span, 0, 1);
    const best = clamp((save?.best || 0) / span, 0, 1);
    ctx.fillStyle = 'rgba(14,8,20,0.55)';
    roundRect(ctx, px, py - 4, pw, 8, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, px, py - 1.5, pw, 3, 1.5); ctx.fill();
    ctx.fillStyle = UI.accent;
    roundRect(ctx, px, py - 1.5, pw * prog, 3, 1.5); ctx.fill();
    ctx.font = `600 11px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    if (best > 0.005) {
      const bxp = px + pw * best;
      ctx.fillStyle = UI.warm;
      ctx.fillRect(bxp - 1, py - 8, 2, 16);
      ctx.textAlign = 'center';
      ctx.fillText('рекорд', clamp(bxp, px + 20, px + pw - 40), py + 20);
    }
    // финиш: флажок в клетку
    const fxp = px + pw;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#140c12' : '#e8ffff';
      ctx.fillRect(fxp - 8 + c * 4, py - 14 + r * 4, 4, 4);
    }
    ctx.fillStyle = '#e8ffff';
    ctx.fillRect(fxp - 0.5, py - 14, 1.5, 18);
    // машина на шкале
    const cx = px + pw * prog;
    ctx.fillStyle = UI.accent;
    ctx.beginPath(); ctx.arc(cx, py, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0e0814'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  // Пыльная буря после STORM_X: плотность растёт к финишу, порывы из state.wind, напор из state.windForce.
  // Сглаживание живёт только у рендера (storm), в state ничего не пишется.
  function drawStormFx(state, dt, time) {
    let target = 0, push = 0;
    if (state && state.x > STORM_X) {
      const ramp = clamp((state.x - STORM_X) / (FINISH_X - STORM_X), 0, 1);
      target = clamp(0.35 + 0.65 * ramp, 0, 1) * (0.75 + 0.25 * clamp(state.wind || 0, 0, 1));
      push = (state.windForce || 0) > 0 ? clamp(state.wind || 0, 0, 1) : 0;
    }
    if (dt <= 0 || dt > 0.2) storm.level = target;
    else storm.level += (target - storm.level) * (1 - Math.exp(-dt * 1.5));
    storm.push += (push - storm.push) * (dt > 0 ? 1 - Math.exp(-dt * 4) : 1);
    if (storm.level < 0.005) return;
    A.drawStorm(ctx, view.w, view.h, time, { level: storm.level, push: storm.push, camX: cam.x * cam.ppm });
  }

  // state может быть null: показываем трассу у старта.
  // В прыжке: индикатор приземления над машиной; на компьютере первые прыжки ещё и подсказка клавиш
  function drawAirUi(state, hints, time) {
    if (!state || state.status !== 'running' || state.onGround || state.ropeOn) return;
    const k = clamp((state.curAir - 0.12) / 0.18, 0, 1);
    if (k <= 0) return;
    const ppm = cam.ppm;
    const r = clamp(ppm * 0.9, 24, 36);
    const x = sx(state.x);
    const y = sy(state.y) - ppm * 1.9 - r;
    const rel = landingAngle(state);
    A.drawLandingGauge(ctx, {
      x, y, r, ground: -groundAngleAt(state.x), pitch: -(state.pitch || 0), risk: landingRisk(rel), zones: LAND_ZONES, alpha: k,
    }, time);
    if (hints && hints.keys) A.drawAirHint(ctx, { x, y, gap: r + 14, alpha: k, fs: view.w < 900 ? 13 : 15 });
  }

  function draw({ state, input, save, screen, time, hints }) {
    const dt = lastTime == null ? 0 : Math.max(0, time - lastTime);
    lastTime = time;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const shift = updateCamera(state, dt);
    const sh = fx ? fx.shake : 0;
    ctx.save();
    if (sh > 0.2) ctx.translate(Math.sin(time * 71) * sh, Math.cos(time * 63) * sh * 0.7);
    const car = drawWorld(state, input, time);
    const run = screen === 'run';
    const ev = updateFx(run ? state : null, input, car, Math.min(dt, 0.1), dt > 0.2 ? { dx: 0, dy: 0 } : shift);
    A.drawParticles(ctx, parts);
    ctx.restore();
    drawStormFx(state, Math.min(dt, 0.1), time);
    A.drawPostFx(ctx, view.w, view.h, time, { flash: ev.flash });
    if (run && state) drawAirUi(state, hints, time);
    // реплика водителя над кабиной
    const q = quips.update(run ? state : null, time);
    if (q && car) {
      const head = A.carToScreen(car, 37, -66);
      const fade = Math.min(1, (q.until - time) / 0.3);
      A.drawQuip(ctx, { x: head.x, y: head.y, text: q.text, alpha: fade, fs: view.w < 700 ? 13 : 15 });
    }
    if (run && state) drawHud(state, save, time);
  }

  resize();
  return { resize, draw, resetRun, view, camera: cam };
}
