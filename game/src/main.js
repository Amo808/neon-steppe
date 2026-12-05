// Экраны, игровой цикл с фиксированным шагом, сохранение и хуки автопроверки.
import { createRun, step, summarize, hookTarget } from './sim.js';
import { UPGRADES, newSave, applyRun, buyUpgrade } from './meta.js';
import { loadSave, writeSave, clearSave, SAVE_KEY } from './storage.js';
import { createInput } from './input.js';
import { createRadio } from './radio.js';
import { createRenderer } from './render.js';
import { COIN_VALUE } from './config.js';

const DT = 1 / 60;
const MAX_STEPS_PER_FRAME = 5;
const SCREENS = ['start', 'run', 'result', 'garage'];
const UPGRADE_IDS = ['engine', 'tank', 'wheels', 'straps'];
const REASON_TEXT = {
  out_of_fuel: ['Топливо кончилось', 'fuel'],
  crashed: ['Авария', 'crash'],
  finished: ['Финиш!', 'finish'],
};
const REASON_NOTE = {
  fuel: 'Бак пуст. Больше топлива даст улучшение «Бак».',
  cabin: 'Машина легла на кабину.',
  flip: 'Машина перевернулась.',
  finish: 'Юрта доехала до стойбища.',
};
const UPGRADE_HINT = {
  engine: 'Выше скорость и разгон',
  tank: 'Больше топлива в баке',
  wheels: 'Цепче и мягче. В прыжке меньше автовыравнивания, больше контроля',
  straps: 'Груз держится крепче',
};

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = createRenderer(canvas);

const game = {
  screen: 'start',
  state: null,
  summary: null,
  save: loadSave(newSave),
  time: 0, // время отрисовки, с
  preview: null, // заезд-витрина для стартового экрана: машина с грузом у старта
  prevBest: 0,
};

const input = createInput({
  gasBtn: $('gas-btn'),
  brakeBtn: $('brake-btn'),
  arkanBtn: $('arkan-btn'),
  onEnter: pressPrimary,
});

// ---------------------------------------------------------------- экраны

function showScreen(name) {
  game.screen = name;
  for (const s of SCREENS) {
    const el = $(`screen-${s}`);
    if (el) el.classList.toggle('active', s === name);
    document.body.classList.toggle(`screen-${s}`, s === name);
  }
  if (name === 'garage') renderGarage();
  if (name === 'result') renderResult();
  if (name !== 'run') input.reset();
  draw();
}

// Радио «Ала-Тоо FM»: включается первым заездом (нужен жест пользователя), M или кнопка выключают
const radio = createRadio();
function updateRadioBtn() {
  const b = $('radio-btn');
  if (!b) return;
  b.classList.toggle('off', radio.muted);
  b.setAttribute('aria-pressed', String(!radio.muted));
  b.querySelector('.st').textContent = radio.muted ? 'Радио выкл' : radio.station;
}
function toggleRadio() { radio.toggleMuted(); if (!radio.muted) radio.start(); updateRadioBtn(); }
$('radio-btn')?.addEventListener('click', toggleRadio);
window.addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat) toggleRadio(); });
updateRadioBtn();

function startRun() {
  radio.start();
  game.state = createRun({ upgrades: { ...game.save.upgrades } });
  game.summary = null;
  renderer.resetRun();
  input.reset();
  showScreen('run');
}

function finishRun() {
  const summary = summarize(game.state);
  game.summary = summary;
  game.save = loadSave(newSave); // другая вкладка могла купить улучшения: берём свежее
  game.prevBest = game.save.best || 0;
  game.save = applyRun(game.save, summary);
  writeSave(game.save);
  showScreen('result');
}

function buy(id) {
  game.save = loadSave(newSave);
  const res = buyUpgrade(game.save, id);
  if (res.ok) {
    game.save = res.save;
    writeSave(game.save);
  }
  if (game.screen === 'garage') renderGarage();
  return res;
}

function resetProgress() {
  clearSave();
  game.save = newSave();
  writeSave(game.save);
  renderGarage();
}

function goto(screen) {
  if (screen === 'run') return startRun();
  if (!SCREENS.includes(screen)) return;
  showScreen(screen);
}

function pressPrimary() {
  if (game.screen === 'start') startRun();
  else if (game.screen === 'result') startRun();
  else if (game.screen === 'garage') startRun();
}

function renderResult() {
  const s = game.summary;
  if (!s) return;
  const [text, cls] = REASON_TEXT[s.reason] ?? ['Заезд окончен', 'crash'];
  const reason = $('result-reason');
  reason.textContent = text;
  reason.className = `reason ${cls}`;
  const note = $('result-note');
  if (note) note.textContent = REASON_NOTE[game.state?.endReason] ?? '';
  const rec = $('result-record');
  if (rec) rec.hidden = !(s.distance > game.prevBest + 0.5 && game.prevBest > 0);
  $('result-distance').textContent = `${Math.floor(s.distance)} м`;
  const cargo = $('result-cargo');
  if (cargo) cargo.textContent = `${s.cargoKept ?? 0} из ${s.cargoTotal ?? 0} (+${s.cargoBonus ?? 0} ₸)`;
  const coins = $('result-coins');
  if (coins) coins.textContent = `${s.coins ?? 0} (+${(s.coins ?? 0) * COIN_VALUE} ₸)`;
  $('result-reward').textContent = `+${s.reward} ₸`;
  $('result-best').textContent = `${Math.floor(game.save.best)} м`;
  $('result-money').textContent = `${game.save.money} ₸`;
}

function renderGarage() {
  $('garage-money').textContent = String(game.save.money);
  const box = $('upgrades');
  box.textContent = '';
  for (const id of UPGRADE_IDS) {
    const up = UPGRADES[id];
    if (!up) continue;
    const level = game.save.upgrades?.[id] ?? 0;
    const max = up.maxLevel ?? 3;
    const cost = level < max ? up.costs[level] : null;

    const row = document.createElement('div');
    row.className = 'upg';
    const info = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = up.name;
    const dots = document.createElement('div');
    dots.className = 'dots';
    dots.setAttribute('aria-label', `Уровень ${level} из ${max}`);
    dots.dataset.level = String(level);
    for (let i = 0; i < max; i++) {
      const d = document.createElement('span');
      d.className = i < level ? 'dot on' : 'dot';
      dots.appendChild(d);
    }
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = UPGRADE_HINT[id] ?? '';
    info.append(name, hint, dots);

    const price = document.createElement('div');
    price.className = cost == null ? 'price max' : 'price';
    price.textContent = cost == null ? 'Максимум' : `${cost} ₸`;

    const btn = document.createElement('button');
    btn.dataset.testid = `buy-${id}`;
    btn.textContent = cost == null ? 'Готово' : 'Купить';
    btn.disabled = cost == null || game.save.money < cost;
    btn.addEventListener('click', () => buy(id));

    row.append(info, price, btn);
    box.appendChild(row);
  }
}

$('start-btn').addEventListener('click', startRun);
$('start-garage-btn').addEventListener('click', () => showScreen('garage'));
$('result-garage-btn').addEventListener('click', () => showScreen('garage'));
$('again-btn').addEventListener('click', startRun);
$('go-btn').addEventListener('click', startRun);
$('reset-btn').addEventListener('click', resetProgress);

// Сохранение поменяли в другой вкладке: подхватить, чтобы не затереть его своей старой копией.
window.addEventListener('storage', (e) => {
  if (e.key !== SAVE_KEY) return;
  game.save = loadSave(newSave);
  game.preview = null;
  if (game.screen === 'garage') renderGarage();
  if (game.screen === 'result') renderResult();
});

// ---------------------------------------------------------------- цикл

const AIR_HINT_JUMPS = 3; // столько первых прыжков на компьютере над машиной видна подсказка вращения
const AIR_UI_TIME = 0.15; // с в воздухе, после которых кнопки и подсказки переключаются на «нос вверх / вниз»

function simStep() {
  if (game.screen !== 'run' || !game.state) return;
  if (game.state.status !== 'running') return;
  const jumps = game.state.jumps;
  step(game.state, input.get(), DT);
  // помех больше на скорости, в буре и в полёте на беркуте
  if ((game.time * 4 | 0) !== game.radioTick) {
    game.radioTick = game.time * 4 | 0;
    const s = game.state;
    radio.setIntensity(Math.min(1, 0.2 + s.speed / 60 + (s.wind || 0) * 0.5 + (s.ropeEagle ? 0.3 : 0)));
  }
  if (game.state.jumps > jumps && (game.save.airHints || 0) < AIR_HINT_JUMPS) {
    game.save = loadSave(newSave); // как в finishRun: свежее сохранение, другая вкладка могла что-то купить
    game.save.airHints = (game.save.airHints || 0) + 1;
    writeSave(game.save);
  }
  if (game.state.status !== 'running') finishRun();
}

// Экранные кнопки: в прыжке «НОС ВВЕРХ / НОС ВНИЗ», на земле «ГАЗ / ТОРМОЗ» (класс body.airborne, см. index.html)
const padMedia = window.matchMedia('(pointer: coarse), (max-width: 899px)');
let padAir = null;
function updatePads(air) {
  if (air === padAir) return;
  padAir = air;
  document.body.classList.toggle('airborne', air);
  $('gas-btn')?.setAttribute('aria-label', air ? 'Нос вверх' : 'Газ');
  $('brake-btn')?.setAttribute('aria-label', air ? 'Нос вниз' : 'Тормоз');
}

function previewState() {
  if (!game.preview) game.preview = createRun({ upgrades: { ...game.save.upgrades } });
  return game.preview;
}

function draw() {
  const run = game.screen === 'run' && game.state;
  const live = !!(run && game.state.status === 'running');
  const roped = live && !!game.state.ropeOn;
  // на верёвке газ и тормоз раскачивают, а не вращают: подписи как на земле
  const air = live && !roped && !game.state.onGround && game.state.curAir > AIR_UI_TIME;
  updatePads(air);
  document.body.classList.toggle('roped', roped);
  document.body.classList.toggle('rope-ready', live && !roped && !!hookTarget(game.state));
  renderer.draw({
    // подсказка клавиш вращения: только без экранных кнопок и только первые прыжки
    hints: { keys: !padMedia.matches && (game.save.airHints || 0) < AIR_HINT_JUMPS },
    state: game.screen === 'start' || !game.state ? (game.screen === 'run' ? null : previewState()) : game.state,
    input: game.screen === 'run' ? input.get() : null,
    save: game.save,
    screen: game.screen,
    time: game.time,
  });
}

let acc = 0;
let last = null;
function frame(now) {
  const t = now / 1000;
  if (last == null) last = t;
  let elapsed = Math.min(0.25, Math.max(0, t - last));
  last = t;
  game.time += elapsed;
  if (!game.paused) acc += elapsed; // пауза для автопроверки: кадр стоит, advanceTime двигает вручную
  let n = 0;
  while (acc >= DT && n < MAX_STEPS_PER_FRAME) {
    simStep();
    acc -= DT;
    n++;
  }
  if (n === MAX_STEPS_PER_FRAME) acc = 0; // отстали: не копим долг
  draw();
  requestAnimationFrame(frame);
}

function onResize() {
  renderer.resize();
  draw();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 150));
window.visualViewport?.addEventListener('resize', onResize);

// ---------------------------------------------------------------- хуки автопроверки

window.render_game_to_text = () =>
  JSON.stringify({ screen: game.screen, state: game.state, save: game.save });

// Не зависит от requestAnimationFrame: работает и во вкладке в фоне.
window.advanceTime = (ms) => {
  const steps = Math.max(0, Math.round(Number(ms) / (1000 / 60)) || 0);
  for (let i = 0; i < steps; i++) {
    game.time += DT;
    simStep();
  }
  draw();
  return window.render_game_to_text();
};

window.__game = {
  startRun,
  setInput: (v) => input.setOverride(v),
  buy: (id) => buy(id),
  goto,
  get screen() { return game.screen; },
  pause: (on = true) => { game.paused = !!on; },
};

showScreen('start');
requestAnimationFrame(frame);
