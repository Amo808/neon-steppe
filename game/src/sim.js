// Симуляция заезда на planck.js (порт Box2D). Детерминирована, без DOM, без Math.random и Date.
// Машина по образцу примера Car из Box2D testbed: корпус, два колеса на WheelJoint с пружиной, мотор.
// Мир planck живёт в неперечисляемом свойстве state._sim, сам state плоский и сериализуемый.
import * as C from './config.js';
import { World, Chain, Edge, Polygon, Circle, WheelJoint, Vec2, Settings } from '../vendor/planck.mjs';
import { heightAt, slopeAt, OBSTACLES, ITEMS, terrainVertices, ANCHORS, anchorInReach, eagleIdlePos } from './track.js';

// Колесо на 135 км/ч крутится ~75 рад/с: штатный предел Box2D (0.5π за шаг) почти впритык.
Settings.maxRotation = 0.95 * Math.PI;

const TAU = Math.PI * 2;
const GROUND = 'ground';

function lvl(upgrades, id) {
  const v = upgrades && Number.isFinite(upgrades[id]) ? Math.floor(upgrades[id]) : 0;
  return Math.max(0, Math.min(3, v));
}

function normAngle(a) {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  if (r < -Math.PI) r += TAU;
  return r;
}

const poly = (pts) => new Polygon(pts.map(([x, y]) => Vec2(x, y)));
const boxPoly = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

// ---------------------------------------------------------------- мир

function buildWorld(s, pose) {
  const world = new World({ gravity: Vec2(0, -C.GRAVITY) });

  // Рельеф: одна цепочка по heightAt, слева стенка
  const ground = world.createBody({ type: 'static', userData: GROUND });
  const verts = terrainVertices(-30, C.FINISH_X + 120, C.TERRAIN_STEP).map((p) => Vec2(p.x, p.y));
  verts.unshift(Vec2(-30, heightAt(-30) + 20));
  ground.createFixture({ shape: new Chain(verts, false), friction: C.GROUND_FRICTION, userData: GROUND });

  // Препятствия: ящики подвижные, остовы неподвижные
  const crates = [];
  OBSTACLES.forEach((ob, i) => {
    const base = heightAt(ob.x);
    const ang = Math.atan(slopeAt(ob.x));
    if (ob.kind === 'crate') {
      const p = pose?.crates?.[i];
      const b = world.createBody({
        type: 'dynamic',
        position: p ? Vec2(p.x, p.y) : Vec2(ob.x - Math.sin(ang) * ob.h / 2, base + Math.cos(ang) * ob.h / 2 + 0.01),
        angle: p ? p.a : ang,
        userData: `crate:${i}`,
      });
      b.createFixture({ shape: boxPoly(-ob.w / 2, -ob.h / 2, ob.w / 2, ob.h / 2), density: C.CRATE_DENSITY, friction: 0.6, userData: 'crate' });
      crates.push(b);
    } else {
      const b = world.createBody({ type: 'static', position: Vec2(ob.x, base - 0.06), angle: ang, userData: `crate:${i}` });
      const hw = ob.w / 2;
      b.createFixture({
        shape: poly([[-hw, 0], [hw, 0], [hw * 0.45, ob.h], [-hw * 0.5, ob.h]]),
        friction: 0.7,
        userData: 'wreck',
      });
      crates.push(b);
    }
  });

  // Машина
  const startY = heightAt(C.START_X) + C.WHEEL_R - C.WHEEL_BACK.y + 0.05;
  const cp = pose?.chassis ?? { x: C.START_X, y: startY, a: 0, vx: 0, vy: 0, w: 0 };
  const chassis = world.createBody({
    type: 'dynamic', position: Vec2(cp.x, cp.y), angle: cp.a, allowSleep: false, bullet: true, userData: 'chassis',
  });
  chassis.createFixture({ shape: poly(C.CHASSIS_POLY), density: C.CHASSIS_DENSITY, friction: 0.5, userData: 'body' });
  chassis.createFixture({
    shape: boxPoly(C.REAR_LIP.x0, C.DECK_Y - 0.05, C.REAR_LIP.x1, C.DECK_Y + C.REAR_LIP.h),
    density: C.CHASSIS_DENSITY, friction: 0.5, userData: 'body',
  });
  chassis.createFixture({
    shape: boxPoly(C.BALLAST.x0, C.BALLAST.y0, C.BALLAST.x1, C.BALLAST.y1),
    density: C.BALLAST.density, friction: 0.5, userData: 'body',
  });
  chassis.createFixture({ shape: poly(C.CABIN), density: 0.3, friction: 0.5, userData: 'cabin' });
  chassis.setLinearVelocity(Vec2(cp.vx, cp.vy));
  chassis.setAngularVelocity(cp.w);

  const wheelFriction = C.WHEEL_FRICTION + C.WHEEL_FRICTION_PER_WHEELS * s.wheels;
  const damping = C.SUSPENSION_DAMPING + C.SUSPENSION_DAMPING_PER_WHEELS * s.wheels;
  const wheels = [];
  const joints = [];
  [C.WHEEL_BACK, C.WHEEL_FRONT].forEach((wp, i) => {
    const wpose = pose?.wheels?.[i];
    const pos = wpose ? Vec2(wpose.x, wpose.y) : chassis.getWorldPoint(Vec2(wp.x, wp.y));
    const wheel = world.createBody({
      type: 'dynamic', position: pos, angle: wpose ? wpose.a : 0, allowSleep: false, bullet: true, userData: 'wheel',
    });
    wheel.createFixture({ shape: new Circle(C.WHEEL_R), density: C.WHEEL_DENSITY, friction: wheelFriction, userData: 'wheel' });
    wheel.setLinearVelocity(Vec2(cp.vx, cp.vy));
    if (wpose) wheel.setAngularVelocity(wpose.w);
    const axis = chassis.getWorldVector(Vec2(0, 1));
    const joint = world.createJoint(new WheelJoint({
      motorSpeed: 0, maxMotorTorque: C.ROLL_TORQUE, enableMotor: true,
      frequencyHz: C.SUSPENSION_HZ, dampingRatio: damping,
    }, chassis, wheel, pos, axis));
    wheels.push(wheel);
    joints.push(joint);
  });

  // Груз кочевья
  const cargo = C.CARGO.map((it, i) => {
    const cpz = pose?.cargo?.[i];
    const body = world.createBody({
      type: 'dynamic',
      position: cpz ? Vec2(cpz.x, cpz.y) : chassis.getWorldPoint(Vec2(it.x, it.y + 0.01)),
      angle: cpz ? cpz.a : cp.a,
      angularDamping: C.CARGO_ANGULAR_DAMPING[s.straps],
      userData: `cargo:${i}`,
    });
    const shape = it.shape === 'circle' ? new Circle(it.r) : boxPoly(-it.hw, -it.hh, it.hw, it.hh);
    body.createFixture({ shape, density: it.density, friction: C.CARGO_FRICTION[s.straps], restitution: 0.05, userData: 'cargo' });
    if (cpz && !cpz.lost) body.setLinearVelocity(Vec2(cp.vx, cp.vy));
    return body;
  });

  const carMass = chassis.getMass() + wheels[0].getMass() + wheels[1].getMass();
  const sim = { world, ground, chassis, wheels, joints, cargo, crates, carMass, toBreak: [] };

  // Ящик под быстрым ударом машины разлетается: контакт отключаем ещё до решателя, чтобы не было проникания
  world.on('pre-solve', (contact) => {
    const fa = contact.getFixtureA();
    const fb = contact.getFixtureB();
    const crateFx = fa.getUserData() === 'crate' ? fa : fb.getUserData() === 'crate' ? fb : null;
    if (!crateFx) return;
    const other = crateFx === fa ? fb : fa;
    const ob = other.getBody();
    if (ob !== chassis && ob !== wheels[0] && ob !== wheels[1]) return;
    const rel = Vec2.sub(chassis.getLinearVelocity(), crateFx.getBody().getLinearVelocity()).length();
    if (rel <= C.CRATE_BREAK_SPEED) return;
    contact.setEnabled(false);
    const i = Number(crateFx.getBody().getUserData().slice(6));
    if (!sim.toBreak.includes(i)) sim.toBreak.push(i);
  });
  return sim;
}

function attach(s, sim) {
  Object.defineProperty(s, '_sim', { value: sim, enumerable: false, writable: true, configurable: true });
}

// После JSON-копии мира нет: собираем его заново по плоским полям (приблизительно, без истории контактов).
function getSim(s) {
  if (s._sim) return s._sim;
  const pose = {
    chassis: { x: s.x, y: s.y, a: s.pitch, vx: s.vx, vy: s.vy, w: s.av || 0 },
    wheels: [
      { x: s.w1x, y: s.w1y, a: s.w1a, w: s.w1w || 0 },
      { x: s.w2x, y: s.w2y, a: s.w2a, w: s.w2w || 0 },
    ],
    cargo: C.CARGO.map((_, i) => ({ x: s[`c${i}x`], y: s[`c${i}y`], a: s[`c${i}a`], lost: !!s[`c${i}lost`] })),
    crates: OBSTACLES.map((_, i) => ({ x: s[`k${i}x`], y: s[`k${i}y`], a: s[`k${i}a`] })),
  };
  const sim = buildWorld(s, pose);
  OBSTACLES.forEach((_, i) => { if (s[`k${i}broken`]) sim.crates[i].setActive(false); });
  C.CARGO.forEach((_, i) => { if (s[`c${i}lost`] && s.x - s[`c${i}x`] > 40) sim.cargo[i].setActive(false); });
  attach(s, sim);
  return sim;
}

// ---------------------------------------------------------------- состояние

function syncState(s, sim) {
  const { chassis, wheels, cargo, crates } = sim;
  const p = chassis.getPosition();
  const v = chassis.getLinearVelocity();
  s.x = p.x;
  s.y = p.y;
  s.vx = v.x;
  s.vy = v.y;
  s.pitch = normAngle(chassis.getAngle());
  s.av = chassis.getAngularVelocity();
  s.speed = Math.hypot(v.x, v.y);
  wheels.forEach((w, i) => {
    const wp = w.getPosition();
    s[`w${i + 1}x`] = wp.x;
    s[`w${i + 1}y`] = wp.y;
    s[`w${i + 1}a`] = normAngle(w.getAngle());
    s[`w${i + 1}w`] = w.getAngularVelocity();
  });
  cargo.forEach((b, i) => {
    const cp = b.getPosition();
    s[`c${i}x`] = cp.x;
    s[`c${i}y`] = cp.y;
    s[`c${i}a`] = normAngle(b.getAngle());
  });
  crates.forEach((b, i) => {
    const kp = b.getPosition();
    s[`k${i}x`] = kp.x;
    s[`k${i}y`] = kp.y;
    s[`k${i}a`] = normAngle(b.getAngle());
  });
}

export function createRun({ upgrades } = {}) {
  const engine = lvl(upgrades, 'engine');
  const tank = lvl(upgrades, 'tank');
  const wheels = lvl(upgrades, 'wheels');
  const straps = lvl(upgrades, 'straps');
  const fuelMax = C.FUEL_BASE + C.FUEL_PER_TANK * tank;
  const s = {
    x: C.START_X, y: 0, vx: 0, vy: 0, pitch: 0, onGround: true,
    fuel: fuelMax, fuelMax, distance: 0, coins: 0, time: 0, status: 'running',
    // дополнительные поля
    speed: 0, av: 0, x0: C.START_X, maxX: C.START_X,
    engine, tank, wheels, straps,
    w1x: 0, w1y: 0, w1a: 0, w1w: 0, w2x: 0, w2y: 0, w2a: 0, w2w: 0,
    cargoTotal: C.CARGO.length, cargoKept: C.CARGO.length,
    crateCount: OBSTACLES.length, hitObstacles: 0,
    airTime: 0, curAir: 0, maxAir: 0, jumps: 0, landings: 0,
    flipTime: 0, stillTime: 0, noFuelTime: 0, endReason: '',
    canisters: 0, itemCount: ITEMS.length,
    wind: 0, windForce: 0, windScale: 1,
    // аркан: висим ли, на какой точке, длина верёвки, сколько висим, кнопка в прошлом шаге, сколько раз цеплялись
    ropeOn: 0, ropeI: -1, ropeLen: 0, ropeT: 0, ropePrev: 0, ropes: 0,
    // ropeEagle: 1, если висим на беркуте (тогда ropeI = номер орла); eagleRides: сколько раз летали
    ropeEagle: 0, eagleRides: 0,
  };
  // беркуты: состояние 0 кружит, 1 несёт машину, 2 улетел; позиция и время в текущем состоянии
  C.EAGLES.forEach((_, i) => { const p = eagleIdlePos(i, 0); s[`e${i}st`] = 0; s[`e${i}x`] = p.x; s[`e${i}y`] = p.y; s[`e${i}t`] = 0; });
  ITEMS.forEach((_, i) => { s[`i${i}taken`] = 0; });
  C.CARGO.forEach((_, i) => { s[`c${i}x`] = 0; s[`c${i}y`] = 0; s[`c${i}a`] = 0; s[`c${i}lost`] = 0; });
  OBSTACLES.forEach((_, i) => { s[`k${i}x`] = 0; s[`k${i}y`] = 0; s[`k${i}a`] = 0; s[`k${i}hit`] = 0; s[`k${i}broken`] = 0; });

  const sim = buildWorld(s, null);
  attach(s, sim);
  // Усадка: машина садится на пружины, груз ложится на крышу. Время заезда не идёт.
  for (const j of sim.joints) { j.setMotorSpeed(0); j.setMaxMotorTorque(C.BRAKE_TORQUE); }
  for (let i = 0; i < C.SETTLE_STEPS; i++) sim.world.step(C.DT, C.VELOCITY_ITERATIONS, C.POSITION_ITERATIONS);
  syncState(s, sim);
  s.x0 = s.x;
  s.maxX = s.x;
  return s;
}

// ---------------------------------------------------------------- шаг

// Инерция машины в полёте относительно центра масс корпуса: корпус + колёса на подвеске (груз на сетке не считаем).
// Момент для вращения в воздухе считаем по ней, иначе колёса съедают часть разворота и цель не достигается.
function airInertia(sim) {
  const { chassis, wheels } = sim;
  const c = chassis.getWorldCenter();
  let I = chassis.getInertia() - chassis.getMass() * Vec2.dot(chassis.getLocalCenter(), chassis.getLocalCenter());
  for (const w of wheels) I += w.getMass() * Vec2.distanceSquared(w.getWorldCenter(), c) + w.getInertia();
  return I;
}

function tagOf(fixture) {
  return fixture.getUserData();
}

function otherFixture(contact, body) {
  const a = contact.getFixtureA();
  return a.getBody() === body ? contact.getFixtureB() : a;
}

function ownFixture(contact, body) {
  const a = contact.getFixtureA();
  return a.getBody() === body ? a : contact.getFixtureB();
}

function isSolidGround(fx) {
  const t = tagOf(fx);
  return t === GROUND || t === 'crate' || t === 'wreck';
}

export function step(state, input = {}, dt = C.DT) {
  const s = state;
  if (s.status !== 'running') return s;
  const sim = getSim(s);
  const { world, chassis, wheels, joints, cargo, crates } = sim;
  const gas = !!(input && input.gas);
  const brake = !!(input && input.brake);
  const throttle = gas && s.fuel > 0;
  // Аркан: нажатие (фронт кнопки) цепляет за ближайшую точку или отпускает верёвку
  const arkan = !!(input && input.arkan);
  moveEagles(s, dt);
  if (arkan && !s.ropePrev) {
    if (s.ropeOn) releaseRope(s);
    else {
      const h = hookTarget(s);
      if (h) {
        s.ropeOn = 1; s.ropeI = h.i; s.ropeEagle = h.eagle ? 1 : 0; s.ropeT = 0; s.ropes += 1;
        s.ropeLen = Math.max(C.ARKAN_MIN_LEN, Math.hypot(h.x - s.x, h.y - s.y));
        if (h.eagle) { s[`e${h.i}st`] = 1; s[`e${h.i}t`] = 0; s.eagleRides += 1; }
      }
    }
  }
  s.ropePrev = arkan ? 1 : 0;

  if (throttle) s.fuel = Math.max(0, s.fuel - C.FUEL_RATE * dt);

  // Мотор на оба колеса: газ крутит вперёд (по часовой), тормоз держит, без ввода лёгкое сопротивление качению.
  // В полёте тормоз колёса не зажимает: иначе отдача тормоза резко клюёт носом, и вращение непредсказуемо.
  const vmax = C.VMAX + C.VMAX_PER_ENGINE * s.engine;
  const torque = C.MOTOR_TORQUE + C.MOTOR_TORQUE_PER_ENGINE * s.engine;
  const flying = s.curAir > C.AIR_MIN_TIME;
  for (const j of joints) {
    if (throttle) { j.setMotorSpeed(-vmax / C.WHEEL_R); j.setMaxMotorTorque(torque); }
    else if (brake && !flying) { j.setMotorSpeed(0); j.setMaxMotorTorque(C.BRAKE_TORQUE); }
    else { j.setMotorSpeed(0); j.setMaxMotorTorque(C.ROLL_TORQUE); }
  }

  // В воздухе газ поднимает нос, тормоз опускает (работает и без топлива).
  // Угловая скорость плавно идёт к целевой и не выходит за AIR_SPIN_LIMIT.
  if (flying && !s.ropeOn) {
    const av = chassis.getAngularVelocity();
    const target = airSpinTarget(s, gas, brake);
    let next = av + C.AIR_SPIN_RESP * (target - av) * dt;
    next = Math.max(-C.AIR_SPIN_LIMIT, Math.min(C.AIR_SPIN_LIMIT, next));
    chassis.applyTorque(airInertia(sim) * (next - av) / dt, true);
  }

  // Сопротивление воздуха на всю машину
  const v = chassis.getLinearVelocity();
  const sp = Math.hypot(v.x, v.y);
  if (sp > 0) {
    const k = -C.DRAG * sim.carMass * sp;
    chassis.applyForceToCenter(Vec2(k * v.x, k * v.y), true);
  }

  // Пыльная буря после STORM_X: встречный ветер порывами, против движения вперёд
  // windScale: множитель ветра (1 по умолчанию; 0 выключает бурю, нужно тестам для сравнения)
  const wind = windAt(s.x, s.time) * (s.windScale ?? 1);
  s.wind = wind;
  s.windForce = 0;
  if (wind > 0 && v.x > 0) {
    const f = C.WIND_ACCEL * sim.carMass * wind * Math.min(1, v.x / C.WIND_FULL_SPEED);
    chassis.applyForceToCenter(Vec2(-f, 0), true);
    s.windForce = f;
  }

  // Крепления: сетка тянет предмет к его месту на крыше и гасит скольжение (сила и противосила).
  // Действует, пока предмет ближе CARGO_NET_REACH к своему месту: сорвало дальше, держит только трение.
  const netK = C.CARGO_NET_K[s.straps];
  const netD = C.CARGO_NET_DAMP[s.straps];
  cargo.forEach((b, i) => {
    if (s[`c${i}lost`]) return;
    const it = C.CARGO[i];
    const pos = b.getPosition();
    const home = chassis.getWorldPoint(Vec2(it.x, it.y));
    const off = Vec2.sub(pos, home);
    if (off.length() > C.CARGO_NET_REACH[s.straps]) return;
    const rel = Vec2.sub(b.getLinearVelocity(), chassis.getLinearVelocityFromWorldPoint(pos));
    const m = b.getMass();
    const f = Vec2.add(Vec2.mul(off, -netK * m), Vec2.mul(rel, -netD * m));
    b.applyForceToCenter(f, true);
    chassis.applyForce(Vec2.neg(f), pos, true);
  });

  if (s.ropeOn) ropeForces(s, sim, gas, brake, dt);

  world.step(dt, C.VELOCITY_ITERATIONS, C.POSITION_ITERATIONS);
  s.time += dt;

  // Касания: колёса и днище о землю, кабина о землю, удары по ящикам
  let grounded = false;
  let cabinHit = false;
  const markCrate = (fx) => {
    const ud = fx.getBody().getUserData();
    if (typeof ud === 'string' && ud.startsWith('crate:')) {
      const i = Number(ud.slice(6));
      if (!s[`k${i}hit`]) { s[`k${i}hit`] = 1; s.hitObstacles += 1; }
    }
  };
  const breakCrate = (i) => {
    s[`k${i}broken`] = 1;
    crates[i].setActive(false);
    const loss = Math.max(0.04, C.CRATE_BREAK_LOSS - C.CRATE_BREAK_LOSS_PER_WHEELS * s.wheels);
    for (const b of [chassis, wheels[0], wheels[1]]) b.setLinearVelocity(Vec2.mul(b.getLinearVelocity(), 1 - loss));
  };
  for (const body of [chassis, wheels[0], wheels[1]]) {
    for (let ce = body.getContactList(); ce; ce = ce.next) {
      const c = ce.contact;
      if (!c.isTouching()) continue;
      const other = otherFixture(c, body);
      if (!isSolidGround(other)) continue;
      markCrate(other);
      const own = tagOf(ownFixture(c, body));
      if (own === 'cabin') { if (tagOf(other) === GROUND) cabinHit = true; }
      else grounded = true;
    }
  }
  for (const i of sim.toBreak) {
    if (s[`k${i}broken`]) continue;
    if (!s[`k${i}hit`]) { s[`k${i}hit`] = 1; s.hitObstacles += 1; }
    breakCrate(i);
  }
  sim.toBreak.length = 0;
  if (grounded) {
    if (s.curAir > 0.25) s.jumps += 1;
    if (s.curAir > 0) s.landings += 1;
    s.curAir = 0;
  } else {
    s.curAir += dt;
    s.airTime += dt;
    if (s.curAir > s.maxAir) s.maxAir = s.curAir;
  }
  s.onGround = grounded;
  // Предел вращения в полёте: удар о ящик или груз в воздухе не раскручивает корпус сверх AIR_SPIN_LIMIT
  if (!grounded && s.curAir > C.AIR_MIN_TIME) {
    const w = chassis.getAngularVelocity();
    if (Math.abs(w) > C.AIR_SPIN_LIMIT) chassis.setAngularVelocity(Math.sign(w) * C.AIR_SPIN_LIMIT);
  }

  // Груз: потерян, если коснулся земли или отстал от корпуса больше чем на 3 м
  const cpos = chassis.getPosition();
  cargo.forEach((b, i) => {
    if (s[`c${i}lost`]) {
      if (b.isActive() && cpos.x - b.getPosition().x > 40) b.setActive(false);
      return;
    }
    let lost = Vec2.distance(b.getPosition(), cpos) > C.CARGO_LOST_DISTANCE;
    for (let ce = b.getContactList(); ce && !lost; ce = ce.next) {
      if (ce.contact.isTouching() && tagOf(otherFixture(ce.contact, b)) === GROUND) lost = true;
    }
    if (lost) { s[`c${i}lost`] = 1; s.cargoKept -= 1; }
  });

  syncState(s, sim);
  if (s.x > s.maxX) s.maxX = s.x;
  s.distance = s.maxX - s.x0;
  checkItems(s);

  // Авария: кабина о землю или корпус перевёрнут дольше FLIP_TIME
  if (cabinHit) { s.status = 'crashed'; s.endReason = 'cabin'; return s; }
  if (Math.abs(s.pitch) > C.FLIP_ANGLE) s.flipTime += dt; else s.flipTime = 0;
  if (s.flipTime > C.FLIP_TIME) { s.status = 'crashed'; s.endReason = 'flip'; return s; }

  if (s.x >= C.FINISH_X) { s.status = 'finished'; s.endReason = 'finish'; return s; }

  if (s.fuel <= 0) {
    s.noFuelTime += dt;
    if (s.speed < C.OUT_OF_FUEL_STILL_SPEED) s.stillTime += dt;
    if (s.stillTime >= C.OUT_OF_FUEL_STILL_TIME || s.noFuelTime >= C.OUT_OF_FUEL_MAX_TIME) {
      s.status = 'out_of_fuel';
      s.endReason = 'fuel';
    }
  }
  return s;
}

// ---------------------------------------------------------------- аркан

// Куда сейчас можно накинуть аркан: ближайшая точка или кружащий беркут в досягаемости; null, если некуда.
export function hookTarget(s) {
  let best = null;
  const ai = anchorInReach(s.x, s.y);
  if (ai >= 0) best = { i: ai, eagle: false, x: ANCHORS[ai].x, y: ANCHORS[ai].y, d: Math.hypot(ANCHORS[ai].x - s.x, ANCHORS[ai].y - s.y) };
  for (let i = 0; i < C.EAGLES.length; i++) {
    if (s[`e${i}st`] !== 0) continue;
    const x = s[`e${i}x`], y = s[`e${i}y`];
    if (x < s.x - C.ARKAN_BEHIND || y < s.y + 1) continue;
    const d = Math.hypot(x - s.x, y - s.y);
    if (d <= C.ARKAN_REACH && (!best || d < best.d)) best = { i, eagle: true, x, y, d };
  }
  return best;
}

// Беркут несёт машину: мягкая подтяжка под птицу (пружина с гашением к точке на EAGLE_ROPE ниже орла)
// плюс компенсация веса, чтобы машина не болталась маятником и груз не слетал.
function eagleCarry(s, sim, a) {
  const { chassis } = sim;
  const p = chassis.getPosition();
  const v = chassis.getLinearVelocity();
  const m = sim.carMass;
  const k = Math.min(1, s.ropeT / 0.8);                 // первые 0.8 с подхват нарастает
  const evx = C.EAGLE_SPEED;
  const fx = m * k * (C.EAGLE_KP * (a.x - 1.5 - p.x) + C.EAGLE_KD * (evx - v.x));
  const fy = m * k * (C.EAGLE_KP * (a.y - C.EAGLE_ROPE - p.y) + C.EAGLE_KD * (0 - v.y) + C.GRAVITY);
  chassis.applyForceToCenter(Vec2(fx, fy), true);
  const av = chassis.getAngularVelocity();
  const pitch = normAngle(chassis.getAngle());
  chassis.applyTorque(airInertia(sim) * (C.ARKAN_LEVEL_K * -pitch - C.ARKAN_LEVEL_D * av), true);
}

// Точка, к которой сейчас привязана верёвка (неподвижная или беркут)
export function ropePoint(s) {
  if (!s.ropeOn) return null;
  if (s.ropeEagle) return { x: s[`e${s.ropeI}x`], y: s[`e${s.ropeI}y`] };
  return ANCHORS[s.ropeI] || null;
}

function moveEagles(s, dt) {
  for (let i = 0; i < C.EAGLES.length; i++) {
    const st = s[`e${i}st`];
    s[`e${i}t`] += dt;
    if (st === 0) {
      const p = eagleIdlePos(i, s.time);
      s[`e${i}x`] = p.x; s[`e${i}y`] = p.y;
    } else if (st === 1) {
      const x = s[`e${i}x`] + C.EAGLE_SPEED * dt;
      const ty = heightAt(x) + C.EAGLE_LIFT_ALT;
      s[`e${i}x`] = x;
      s[`e${i}y`] += (ty - s[`e${i}y`]) * Math.min(1, 1.5 * dt);
      if (s[`e${i}t`] > C.EAGLE_TIME && s.ropeOn && s.ropeEagle && s.ropeI === i) releaseRope(s);
    } else {
      s[`e${i}x`] += C.EAGLE_SPEED * 1.2 * dt;
      s[`e${i}y`] += 6 * dt;
    }
  }
}

function releaseRope(s) {
  if (s.ropeOn && s.ropeEagle) { s[`e${s.ropeI}st`] = 2; s[`e${s.ropeI}t`] = 0; }
  s.ropeEagle = 0;
  s.ropeOn = 0;
  s.ropeI = -1;
  s.ropeT = 0;
}

// Верёвка как трос: тянет корпус к точке, только когда натянута; газ и тормоз качают по касательной.
function ropeForces(s, sim, gas, brake, dt) {
  const a = ropePoint(s);
  s.ropeT += dt;
  if (!a || (!s.ropeEagle && s.ropeT > C.ARKAN_MAX_TIME)) { releaseRope(s); return; }
  const hang = s.ropeEagle ? C.EAGLE_ROPE : Math.max(C.ARKAN_MIN_LEN, a.y - heightAt(a.x) - C.ARKAN_HANG);
  if (s.ropeLen > hang) s.ropeLen = Math.max(hang, s.ropeLen - C.ARKAN_REEL * dt);
  const { chassis } = sim;
  const p = chassis.getPosition();
  const v = chassis.getLinearVelocity();
  if (s.ropeEagle) { eagleCarry(s, sim, a); return; }
  const dx = a.x - p.x, dy = a.y - p.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / d, uy = dy / d;            // к точке
  const m = sim.carMass;
  if (d > s.ropeLen) {
    const away = -(v.x * ux + v.y * uy);      // скорость от точки
    const f = m * (C.ARKAN_K * (d - s.ropeLen) + C.ARKAN_DAMP * Math.max(0, away));
    chassis.applyForceToCenter(Vec2(ux * f, uy * f), true);
  }
  // касательная, смотрящая вперёд по трассе
  let tx = uy, ty = -ux;
  if (tx < 0) { tx = -tx; ty = -ty; }
  // корпус на верёвке держится почти ровно (как машина на стропе), иначе рывок раскручивает его и груз слетает
  const av = chassis.getAngularVelocity();
  const pitch = normAngle(chassis.getAngle());
  chassis.applyTorque(airInertia(sim) * (C.ARKAN_LEVEL_K * -pitch - C.ARKAN_LEVEL_D * av), true);
  const pump = (gas ? 1 : 0) - (brake ? 1 : 0);
  if (pump) chassis.applyForceToCenter(Vec2(tx * m * C.ARKAN_PUMP * pump, ty * m * C.ARKAN_PUMP * pump), true);
}

// Наклон рельефа под машиной (рад, плюс = подъём вперёд): по точкам x ± GROUND_REF_HALF.
export function groundAngleAt(x) {
  const d = C.GROUND_REF_HALF;
  return Math.atan((heightAt(x + d) - heightAt(x - d)) / (2 * d));
}

// Наклон корпуса относительно рельефа под ним (рад): плюс = нос выше уклона.
export function landingAngle(state) {
  return normAngle((state.pitch || 0) - groundAngleAt(state.x));
}

// Насколько опасно приземление при таком относительном наклоне: 'safe' | 'edge' | 'crash'.
export function landingRisk(rel) {
  const a = Math.abs(rel);
  const safe = rel >= 0 ? C.LAND_SAFE_UP : C.LAND_SAFE_DOWN;
  const crash = rel >= 0 ? C.LAND_CRASH_UP : C.LAND_CRASH_DOWN;
  return a <= safe ? 'safe' : a < crash ? 'edge' : 'crash';
}

// Сила самовыравнивания в воздухе по уровню колёс: 0 = нет (полный контроль)
export function airStab(wheels) {
  return C.AIR_STAB[Math.max(0, Math.min(3, wheels | 0))] ?? 0;
}

// Целевая угловая скорость корпуса в воздухе (рад/с): газ = нос вверх, тормоз = нос вниз.
// Поверх ввода работает стабилизация к уклону под машиной (на wheels 0 сильная, на 3 нет):
// без ввода корпус сам выравнивается, с вводом наклон упирается в равновесие AIR_SPIN_TARGET / AIR_STAB.
export function airSpinTarget(s, gas, brake) {
  const dir = gas === brake ? 0 : gas ? 1 : -1;
  const k = airStab(s.wheels);
  const stab = k > 0 ? Math.max(-C.AIR_STAB_SPIN_MAX, Math.min(C.AIR_STAB_SPIN_MAX, -k * landingAngle(s))) : 0;
  return Math.max(-C.AIR_SPIN_LIMIT, Math.min(C.AIR_SPIN_LIMIT, dir * C.AIR_SPIN_TARGET + stab));
}

// Сила бури 0..1 (уже с порывом) в точке x в момент t. До STORM_X ноль. Детерминирована: только синусы от x и t.
export function windAt(x, t) {
  if (!(x > C.STORM_X)) return 0;
  const ramp = Math.min(1, (x - C.STORM_X) / (C.FINISH_X - C.STORM_X));
  const storm = C.STORM_BASE + (1 - C.STORM_BASE) * ramp;
  const gust = 0.6 + 0.25 * Math.sin(t * 1.7 + x * 0.05) + 0.15 * Math.sin(t * 4.3 + x * 0.13);
  return storm * gust;
}

// Подбор предметов по расстоянию от центра корпуса и колёс. Тел в мире нет, физику не трогает.
// Что подобрано, хранится плоскими флагами i<n>taken: переживает JSON-копию, повторно не берётся.
function checkItems(s) {
  const r = C.PICKUP_RADIUS;
  const r2 = r * r;
  const xMin = Math.min(s.x, s.w1x, s.w2x) - r;
  const xMax = Math.max(s.x, s.w1x, s.w2x) + r;
  const pts = [[s.x, s.y], [s.w1x, s.w1y], [s.w2x, s.w2y]];
  for (let i = 0; i < ITEMS.length; i++) {
    const it = ITEMS[i];
    if (it.x < xMin) continue;
    if (it.x > xMax) break; // ITEMS отсортированы по x
    if (s[`i${i}taken`]) continue;
    let hit = false;
    for (const [px, py] of pts) {
      const dx = it.x - px, dy = it.y - py;
      if (dx * dx + dy * dy <= r2) { hit = true; break; }
    }
    if (!hit) continue;
    s[`i${i}taken`] = 1;
    if (it.kind === 'coin') s.coins += 1;
    else {
      s.fuel = Math.min(s.fuelMax, s.fuel + C.CANISTER_FUEL_SHARE * s.fuelMax);
      s.canisters += 1;
      // заправились на накате: отсчёт «без топлива» начинается заново
      s.noFuelTime = 0;
      s.stillTime = 0;
    }
  }
}

export function summarize(state) {
  const finished = state.status === 'finished';
  const distance = state.distance;
  const coins = state.coins || 0;
  const cargoTotal = state.cargoTotal ?? C.CARGO.length;
  const cargoKept = Math.max(0, state.cargoKept ?? 0);
  // Груз ценен, только если его везли: бонус растёт с пройденным путём (полный на 500 м и дальше).
  const cargoBonus = Math.floor(cargoKept * C.CARGO_VALUE * Math.min(1, distance / 500));
  const reward = Math.floor(distance) + coins * C.COIN_VALUE + cargoBonus + (finished ? C.FINISH_BONUS : 0);
  return { distance, coins, finished, reason: state.status, reward, cargoTotal, cargoKept, cargoBonus };
}
