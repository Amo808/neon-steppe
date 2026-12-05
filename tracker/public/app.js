// Неоновая степь · Трекер. Клиент на чистом JS без сборки.
// Данные с сервера вставляются только через textContent и createElement, innerHTML не используется.
import { renderMarkdown } from './lib/markdown.js';
import { diffLines, diffStats, foldContext } from './lib/diff.js';

// ---------- Справочники ----------
const STATUSES = [
  { id: 'backlog', label: 'Бэклог', empty: 'Идеи на потом' },
  { id: 'todo', label: 'К работе', empty: 'Отсюда агент берёт карточки «Для агента»' },
  { id: 'in_progress', label: 'В работе', empty: 'Сейчас никто не работает' },
  { id: 'review', label: 'На проверке', empty: 'Сюда приходит работа на приёмку' },
  { id: 'done', label: 'Готово', empty: 'Принятые задачи появятся здесь' },
];
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.id, s]));
const ROLE = { admin: 'Админ', member: 'Участник', agent: 'Агент' };
const RUN = {
  running: { short: 'Агент работает', icon: 'spinner' },
  awaiting_review: { short: 'Ждёт решения', icon: 'clock' },
  approved: { short: 'Принято', icon: 'check' },
  rejected: { short: 'Возвращено', icon: 'undo' },
  failed: { short: 'Не прошло', icon: 'x' },
  queued: { short: 'В очереди', icon: 'dashed' },
};
const FILE_STATUS = { added: 'новый', modified: 'изменён', deleted: 'удалён' };
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const POLL_MS = 5000;
const AVATAR_COLORS = ['#8fb3ff', '#c3a6ff', '#ffb38a', '#7fd1c3', '#f2a7c3', '#d9c78f', '#9fd38b'];
const PAGES = {
  my: 'Мои задачи', board: 'Доска', agents: 'Агенты', archive: 'Архив',
  users: 'Пользователи', pipeline: 'Конвейер', settings: 'Настройки',
};
const BASE_ROUTES = ['my', 'board', 'agents', 'archive', 'users', 'pipeline', 'settings'];

const ERRORS = {
  review_gate: 'Агентскую карточку на проверке двигает только решение админа, а в «Готово» её переносит «Принять».',
  archived: 'Задача в архиве. Сначала верните её.',
  workdir_changed: 'Копию игры изменили после проверки ревьюером. Принять нельзя, верните карточку агенту.',
  base_changed: 'Живая игра изменилась после начала прогона. Принять нельзя, верните карточку агенту.',
  no_run_to_review: 'Нет работы, которая ждёт решения.',
  already_running: 'Агент уже работает. Дождитесь конца прогона или остановите его.',
  not_running: 'Агент сейчас не запущен из трекера.',
  login_taken: 'Такой логин уже занят.',
  not_claimable: 'Карточку сейчас нельзя взять в работу.',
};
const FIELD_ERRORS = {
  title: 'Введите название задачи.',
  login: 'Введите логин.',
  name: 'Введите имя.',
  password: 'Пароль должен быть не короче 6 символов.',
  newPassword: 'Новый пароль должен быть не короче 6 символов.',
  oldPassword: 'Введите текущий пароль.',
  role: 'Выберите роль.',
  reason: 'Напишите причину возврата: что исправить агенту.',
  body: 'Напишите текст комментария.',
  dueDate: 'Срок указан неверно.',
  assigneeId: 'Такого исполнителя нет.',
  taskId: 'Такой карточки нет.',
};

// ---------- Настройки интерфейса (localStorage) ----------
const PREFS_KEY = 'tracker.prefs';
const DEFAULT_PREFS = { density: 'normal', home: 'board', reduceMotion: false, hlMine: true, hlReview: true };
function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { ...DEFAULT_PREFS }; }
}
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs)); } catch { /* приватный режим */ }
  applyPrefs();
}
function applyPrefs() {
  document.body.classList.toggle('compact', state.prefs.density === 'compact');
  document.body.classList.toggle('reduce-motion', !!state.prefs.reduceMotion);
}
const reducedMotion = () => state.prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Состояние ----------
const state = {
  user: null,
  users: [],
  tasks: [],
  archived: [],
  runs: [],
  runsLoaded: false,
  pipeline: { running: false, startedAt: null },
  pipelineConfig: null,
  route: 'board',
  base: 'board',
  routeId: null,
  runDetail: null,
  filter: 'all',
  query: '',
  tasksSig: '',
  runsSig: '',
  dragging: null,
  panel: null,
  diffCache: new Map(),
  prefs: loadPrefs(),
};

const root = document.getElementById('app');
const toastsEl = document.getElementById('toasts');

// ---------- DOM ----------
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'testid') el.dataset.testid = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  board: 'M4 4h4.5v16H4z M10 4h4.5v10H10z M16 4h4v13h-4z',
  my: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6',
  agents: 'M8 8h8v8H8z M4 10h2 M4 14h2 M18 10h2 M18 14h2 M10 4v2 M14 4v2 M10 18v2 M14 18v2',
  archive: 'M3 5h18v4H3z M5 9v10h14V9 M10 13h4',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3 19c0-3 2.7-5 6-5s6 2 6 5 M16 5.4a3 3 0 0 1 0 5.4 M18 14.2c1.8.6 3 2.3 3 4.8',
  pipeline: 'M4 6h4v4H4z M16 14h4v4h-4z M8 8h4a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M4 12h2 M18 12h2 M12 4v2 M12 18v2 M6.3 6.3l1.4 1.4 M16.3 16.3l1.4 1.4 M6.3 17.7l1.4-1.4 M16.3 7.7l1.4-1.4',
  keyboard: 'M3 7h18v10H3z M7 11h.01 M11 11h.01 M15 11h.01 M8 14h8',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  plus: 'M12 5v14 M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4',
  close: 'M6 6l12 12 M18 6L6 18',
  x: 'M7 7l10 10 M17 7L7 17',
  more: 'M6 12h.01 M12 12h.01 M18 12h.01',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3 M10 16l-4-4 4-4 M6 12h10',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  comment: 'M4 5h16v11H9l-5 4z',
  check: 'M5 12l5 5 9-10',
  alert: 'M12 9v4 M12 16.5h.01 M10.3 4.3L2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z',
  play: 'M8 5v14l11-7z',
  stop: 'M7 7h10v10H7z',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  undo: 'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  logo: 'M3 18c3.5-5 6.5-7.5 9-7.5s5.5 2.5 9 7.5 M12 7.5h.01',
  key: 'M14 10a4 4 0 1 0-1.2 2.8L20 20 M17 17l2-2',
  power: 'M12 3v8 M6.3 7.3a8 8 0 1 0 11.4 0',
  shield: 'M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z',
  code: 'M8 8l-4 4 4 4 M16 8l4 4-4 4',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  send: 'M4 12l16-8-6 16-2-7z',
  minus: 'M6 12h12',
  dashed: 'M12 3a9 9 0 0 1 0 18a9 9 0 0 1 0-18',
  spinner: 'M12 3a9 9 0 1 0 9 9',
};
function svg(size) {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('width', size); el.setAttribute('height', size);
  el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('fill', 'none');
  el.setAttribute('aria-hidden', 'true');
  return el;
}
function icon(name, size = 16) {
  const el = svg(size);
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', name === 'more' || name === 'logo' ? '2.6' : '1.8');
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  if (name === 'dashed') el.setAttribute('stroke-dasharray', '3.2 3');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICONS[name]);
  el.append(p);
  if (name === 'spinner') el.classList.add('spin');
  return el;
}
/** Иконка статуса колонки: пунктир, пустой круг, половина, три четверти, галочка. */
const STATUS_COLOR = { backlog: '#7d868f', todo: '#9aa4ae', in_progress: '#7aa2f7', review: '#b48efa', done: '#3ecf8e' };
function statusIcon(status, size = 14) {
  const el = svg(size);
  el.classList.add('st');
  el.setAttribute('viewBox', '0 0 16 16');
  const color = STATUS_COLOR[status] || '#9aa4ae';
  const add = (tag, attrs) => { const c = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v); el.append(c); };
  if (status === 'done') {
    add('circle', { cx: 8, cy: 8, r: 7, fill: color });
    add('path', { d: 'M5 8.2l2 2 4-4.2', stroke: '#0e1114', 'stroke-width': '1.8', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  } else {
    add('circle', { cx: 8, cy: 8, r: 6.25, stroke: color, 'stroke-width': '1.5', fill: 'none', ...(status === 'backlog' ? { 'stroke-dasharray': '2.4 2.2' } : {}) });
    if (status === 'in_progress') add('path', { d: 'M8 4.5a3.5 3.5 0 0 1 0 7z', fill: color });
    if (status === 'review') add('path', { d: 'M8 4.5a3.5 3.5 0 1 1-3.5 3.5H8z', fill: color });
  }
  return el;
}

// ---------- Форматы ----------
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => dayKey(new Date());
function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = `${d.getHours()}:${pad(d.getMinutes())}`;
  const now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return `сегодня, ${time}`;
  if (dayKey(d) === dayKey(y)) return `вчера, ${time}`;
  const year = d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}, ${time}`;
}
const fmtClock = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
function fmtDue(due) {
  if (!due) return '';
  const [y, m, d] = due.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt - today) / 86400000);
  if (diff === 0) return 'сегодня';
  if (diff === 1) return 'завтра';
  if (diff === -1) return 'вчера';
  return `${d} ${MONTHS[m - 1]}${y !== today.getFullYear() ? ` ${y}` : ''}`;
}
function dueState(task) {
  if (!task.dueDate || task.status === 'done') return '';
  if (task.dueDate < todayKey()) return 'overdue';
  const t = new Date(); t.setDate(t.getDate() + 1);
  if (task.dueDate <= dayKey(t)) return 'soon';
  return '';
}
const money = (v) => (v === null || v === undefined ? '—' : `$${Number(v).toFixed(2)}`);
function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 1) return 'меньше секунды';
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} мин ${s % 60} с`;
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}
const runDuration = (run) => (run?.startedAt && run?.finishedAt ? new Date(run.finishedAt) - new Date(run.startedAt) : NaN);
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100; const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function avatar(user, { lg = false } = {}) {
  if (!user) return null;
  if (user.role === 'agent') return h('span', { class: `avatar bot${lg ? ' lg' : ''}`, title: user.name, role: 'img', 'aria-label': user.name }, icon('agents', lg ? 15 : 12));
  const color = AVATAR_COLORS[(user.id ?? 0) % AVATAR_COLORS.length];
  return h('span', { class: `avatar${lg ? ' lg' : ''}`, style: `background:${color}`, title: user.name, role: 'img', 'aria-label': user.name }, initials(user.name));
}
const userById = (id) => state.users.find((u) => u.id === id) || null;
function runChip(status, { lg = false, testid } = {}) {
  const r = RUN[status] || RUN.queued;
  return h('span', { class: `chip ${status}${lg ? ' lg' : ''}`, testid }, icon(r.icon, 13), r.short);
}

// ---------- API ----------
class ApiError extends Error {
  constructor(status, body) {
    super(body?.reason || body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body || {};
  }
}
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/me' && state.user) {
    state.user = null;
    render();
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
function errorText(e) {
  if (!(e instanceof ApiError)) return 'Нет связи с сервером. Проверьте, что он запущен.';
  const b = e.body;
  if (b.reason && ERRORS[b.reason]) {
    const files = Array.isArray(b.files) && b.files.length ? ` Файлы: ${b.files.join(', ')}.` : '';
    return ERRORS[b.reason] + files;
  }
  if (b.error === 'validation' && b.details) {
    const d = b.details;
    if (d.role === 'cannot_change_own_role') return 'Свою роль менять нельзя.';
    if (d.active === 'cannot_disable_self') return 'Себя отключить нельзя.';
    if (d.oldPassword === 'wrong') return 'Текущий пароль введён неверно.';
    const key = Object.keys(d)[0];
    return FIELD_ERRORS[key] || 'Проверьте заполнение полей.';
  }
  if (e.status === 403) return 'Недостаточно прав для этого действия.';
  if (e.status === 404) return 'Не найдено: возможно, её уже удалили.';
  if (e.status === 401) return 'Сессия закончилась, войдите снова.';
  return 'Что-то пошло не так на сервере. Повторите позже.';
}
function toast(text, kind = 'ok') {
  const el = h('div', { class: `toast ${kind}`, testid: 'toast' }, icon(kind === 'err' ? 'alert' : 'check'), h('span', { text }));
  toastsEl.append(el);
  setTimeout(() => { el.classList.add('hide'); setTimeout(() => el.remove(), 200); }, kind === 'err' ? 5200 : 2600);
}

// ---------- Маршруты ----------
// #/my, #/board, #/tasks/12, #/agents, #/runs/5, #/archive, #/users, #/pipeline, #/settings
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [a, b] = raw.split('/');
  const id = Number(b) || null;
  if (a === 'tasks' && id) return { route: 'tasks', id };
  if (a === 'runs' && id) return { route: 'runs', id };
  if (BASE_ROUTES.includes(a)) return { route: a, id: null };
  return { route: null, id: null };
}
const taskHref = (id) => `#/tasks/${id}`;
const runHref = (id) => `#/runs/${id}`;
function go(hash) {
  if (location.hash !== hash) location.hash = hash;
  else onRoute();
}
function openTask(id) { go(taskHref(id)); }
function closePanel() {
  if (state.panel?.kind === 'task') {
    if (state.panel.dirty && !confirm('Закрыть без сохранения изменений?')) return;
    state.panel.dirty = false;
    go(`#/${state.base}`);
  } else { state.panel = null; renderPanel(); }
}
const isAdmin = () => state.user?.role === 'admin';

// ---------- Загрузка ----------
async function loadUsers() { state.users = (await api('GET', '/api/users')).users; }
async function loadTasks() {
  const { tasks } = await api('GET', '/api/tasks');
  state.tasks = tasks;
  const sig = JSON.stringify(tasks.map((t) => [t.id, t.status, t.position, t.title, t.description.length, t.assigneeId, t.dueDate, t.agentTask, t.commentsCount, t.run?.id, t.run?.status, t.updatedAt]));
  const changed = sig !== state.tasksSig;
  state.tasksSig = sig;
  return changed;
}
async function loadArchived() { state.archived = (await api('GET', '/api/tasks?archived=1')).tasks; }
async function loadRuns() {
  const { runs } = await api('GET', '/api/runs');
  state.runs = runs;
  state.runsLoaded = true;
  const sig = JSON.stringify(runs.map((r) => [r.id, r.status, r.costUsd, r.finishedAt, r.taskStatus]));
  const changed = sig !== state.runsSig;
  state.runsSig = sig;
  return changed;
}
async function loadPipeline() { state.pipeline = await api('GET', '/api/pipeline/status'); }
async function loadRunDetail(id) { state.runDetail = await api('GET', `/api/runs/${id}`); }
async function loadPipelineConfig() { state.pipelineConfig = await api('GET', '/api/pipeline/config'); }

// ---------- Вход ----------
function renderLogin() {
  closeOverlay();
  const err = h('div', { class: 'error-text', testid: 'login-error', role: 'alert' });
  const login = h('input', { class: 'input', id: 'login', name: 'login', autocomplete: 'username', testid: 'login-input', required: true });
  const pass = h('input', { class: 'input', id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', testid: 'password-input', required: true });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'login-submit' }, 'Войти');
  const form = h('form', {
    testid: 'login-form',
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      submit.disabled = true;
      try {
        const { user } = await api('POST', '/api/auth/login', { login: login.value, password: pass.value });
        state.user = user;
        await boot();
      } catch (ex) {
        err.textContent = ex instanceof ApiError && ex.status === 401 ? 'Неверный логин или пароль, либо учётная запись отключена.' : errorText(ex);
        submit.disabled = false;
        pass.select();
      }
    },
  },
  h('label', { class: 'field', for: 'login' }, h('span', { text: 'Логин' }), login),
  h('label', { class: 'field', for: 'password' }, h('span', { text: 'Пароль' }), pass),
  err, submit);

  root.replaceChildren(h('main', { class: 'login' },
    h('div', { class: 'login-card' },
      h('div', { class: 'login-brand' }, h('div', { class: 'logo' }, icon('logo', 22))),
      h('h1', { text: 'Неоновая степь · Трекер' }),
      h('p', { class: 'lead', text: 'Доска задач по игре «Неоновая степь». Задачи берут люди и ИИ-агенты, админ принимает работу агентов перед выкладкой в игру.' }),
      form,
      h('div', { class: 'login-hint' },
        'Тестовое задание. Учётки для проверки: ',
        h('code', { text: 'admin / admin123' }), ' и ', h('code', { text: 'member / member123' }), '.'))));
  login.focus();
}

// ---------- Каркас ----------
let shell = null;
function buildShell() {
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Навигация' });
  const scrim = h('div', { class: 'scrim', onclick: () => { closeSidebar(); if (state.panel && window.innerWidth <= 900) closePanel(); } });
  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Открыть меню', 'aria-controls': 'sidebar', onclick: openSidebar }, icon('menu', 20)),
    h('span', { class: 'title' }),
    h('button', { class: 'icon-btn', 'aria-label': 'Поиск и переход', onclick: openPalette }, icon('search', 20)),
    h('button', { class: 'icon-btn', 'aria-label': 'Новая задача', onclick: () => openNewTask() }, icon('plus', 20)));
  const page = h('div', { class: 'page', id: 'page' });
  const panel = h('section', { class: 'panel', id: 'panel', role: 'dialog', 'aria-modal': 'false', 'aria-hidden': 'true' });
  const main = h('main', { class: 'main' }, topbar, page);
  root.replaceChildren(h('div', { class: 'shell' }, sidebar, main), scrim, panel);
  shell = { sidebar, scrim, topbar, page, panel };
}
function openSidebar() {
  shell.sidebar.classList.add('open');
  shell.scrim.classList.add('open');
  shell.sidebar.querySelector('.nav-item')?.focus();
}
function closeSidebar() {
  if (!shell?.sidebar.classList.contains('open')) return;
  shell.sidebar.classList.remove('open');
  if (!(state.panel && window.innerWidth <= 900)) shell.scrim.classList.remove('open');
}

const waitingReview = () => state.tasks.filter((t) => t.agentTask && t.run?.status === 'awaiting_review');
const myTasks = () => state.tasks.filter((t) => t.assigneeId === state.user.id);
const myOverdue = () => myTasks().filter((t) => dueState(t) === 'overdue');
const agentRunning = () => state.pipeline.running || state.tasks.some((t) => t.run?.status === 'running');

function renderSidebar() {
  const waiting = waitingReview().length;
  const overdue = myOverdue().length;
  const current = state.route === 'tasks' ? state.base : state.route === 'runs' ? 'agents' : state.route;
  const item = (route, label, ic, testid, extra) => h('a', {
    class: 'nav-item', href: `#/${route}`, testid, 'aria-current': current === route ? 'page' : null,
  }, icon(ic, 17), h('span', { text: label }), extra);
  const badge = (n, title) => (n ? h('span', { class: 'nav-count', title, 'aria-label': title, text: n }) : null);
  const u = state.user;
  shell.sidebar.replaceChildren(
    h('div', { class: 'brand' }, h('div', { class: 'logo' }, icon('logo', 18)),
      h('div', null, h('div', { class: 'brand-name', text: 'Неоновая степь' }), h('div', { class: 'brand-sub', text: 'Трекер задач' }))),
    h('button', { class: 'nav-search', onclick: openPalette, 'aria-label': 'Поиск и переход, Ctrl+K' }, icon('search', 15), 'Поиск и переход', h('span', { class: 'kbd', text: 'Ctrl K' })),
    h('nav', { class: 'nav', 'aria-label': 'Разделы' },
      item('my', 'Мои задачи', 'my', 'tab-my', badge(overdue, `${overdue} ${plural(overdue, 'моя задача просрочена', 'мои задачи просрочены', 'моих задач просрочено')}`)),
      item('board', 'Доска', 'board', 'tab-board'),
      item('agents', 'Агенты', 'agents', 'tab-agents',
        waiting ? badge(waiting, `${waiting} ${plural(waiting, 'работа ждёт', 'работы ждут', 'работ ждут')} приёмки`)
          : agentRunning() ? h('span', { class: 'nav-live', title: 'Агент работает' }, h('span', { class: 'live-dot' })) : null),
      h('div', { class: 'nav-sep' }),
      item('archive', 'Архив', 'archive', 'tab-archive'),
      h('a', { class: 'nav-item', href: '/game/', target: '_blank', rel: 'noopener', testid: 'game-link' }, icon('external', 17), h('span', { text: 'Открыть игру' }))),
    isAdmin() ? h('nav', { class: 'nav', 'aria-label': 'Администрирование' },
      h('div', { class: 'nav-sep' }),
      h('div', { class: 'brand-sub', style: 'padding:0 10px 6px', text: 'Администрирование' }),
      item('users', 'Пользователи', 'users', 'tab-admin'),
      item('pipeline', 'Конвейер', 'pipeline', 'tab-pipeline')) : null,
    h('div', { class: 'sidebar-foot' },
      h('button', {
        class: 'profile', style: 'border:0;cursor:pointer;text-align:left;width:100%;color:inherit', testid: 'profile-btn', 'aria-haspopup': 'menu',
        'aria-label': `${u.name}, ${ROLE[u.role]}. Меню профиля`,
        onclick: (e) => showMenu(e.currentTarget, [
          { text: 'Настройки', icon: 'settings', testid: 'settings-link', onSelect: () => go('#/settings') },
          { text: 'Горячие клавиши', icon: 'keyboard', onSelect: openHelp },
          '-',
          { text: 'Выйти', icon: 'logout', testid: 'logout-btn', onSelect: logout },
        ], { origin: 'bottom left' }),
      },
      avatar(u, { lg: true }),
      h('div', { style: 'min-width:0' }, h('div', { class: 'profile-name', text: u.name }), h('div', { class: 'profile-role', text: ROLE[u.role] || '' })),
      h('span', { style: 'margin-left:auto;color:var(--text-3);display:inline-flex' }, icon('more')))));
}

async function logout() {
  try { await api('POST', '/api/auth/logout'); } catch { /* сессия уже недействительна */ }
  state.user = null;
  state.panel = null;
  shell = null;
  clearInterval(pollTimer);
  history.replaceState(null, '', '#/');
  render();
}

function render() {
  if (!state.user) { shell = null; renderLogin(); return; }
  if (!shell) buildShell();
  renderSidebar();
  renderPage();
  renderPanel();
}

function renderPage() {
  const pageRoute = state.route === 'tasks' ? state.base : state.route;
  const title = state.route === 'runs' ? `Прогон ${state.routeId}` : PAGES[pageRoute] || 'Доска';
  shell.topbar.querySelector('.title').textContent = title;
  document.title = `${title} · Неоновая степь`;
  const page = shell.page;
  page.className = `page${pageRoute !== 'board' ? ' narrow' : ''}${pageRoute === 'settings' ? ' settings' : ''}`;
  const views = { my: myView, board: boardView, agents: agentsView, runs: runView, archive: archiveView, users: usersView, pipeline: pipelineView, settings: settingsView };
  page.replaceChildren(...(views[pageRoute] || boardView)());
  if (pageRoute === 'board') { renderBoardColumns(); bindBoardScroll(); }
}

function pageHead(title, text, ...actions) {
  const acts = actions.filter(Boolean);
  return h('div', { class: 'page-head' },
    h('div', { style: 'min-width:0;flex:1 1 360px' }, h('h1', { text: title }), text ? h('p', { text }) : null),
    acts.length ? h('div', { class: 'actions' }, acts) : null);
}
function crumbs(items) {
  const back = h('button', { class: 'icon-btn', 'aria-label': 'Назад', title: 'Назад', onclick: () => { if (history.length > 1) history.back(); else go(items[0].href); } }, icon('back', 18));
  const nav = h('nav', { class: 'crumbs', 'aria-label': 'Хлебные крошки' }, back);
  items.forEach((it, i) => {
    if (i) nav.append(h('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }));
    nav.append(it.href ? h('a', { href: it.href, text: it.text }) : h('span', { class: 'here', 'aria-current': 'page', text: it.text }));
  });
  return nav;
}

// ---------- Мои задачи ----------
function dueNode(t) {
  if (!t.dueDate) return null;
  const due = dueState(t);
  return h('span', { class: `meta ${due}`, testid: 'card-due', title: due === 'overdue' ? 'Срок прошёл' : 'Срок' },
    icon(due === 'overdue' ? 'alert' : 'calendar', 13), due === 'overdue' ? `${fmtDue(t.dueDate)}, просрочено` : fmtDue(t.dueDate));
}
function myView() {
  const mine = myTasks();
  const today = todayKey();
  const t1 = new Date(); t1.setDate(t1.getDate() + 1);
  const soonKey = dayKey(t1);
  const open = mine.filter((t) => t.status !== 'done');
  const groups = [
    ['Просрочено', open.filter((t) => t.dueDate && t.dueDate < today)],
    ['Сегодня и завтра', open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= soonKey)],
    ['Позже', open.filter((t) => t.dueDate && t.dueDate > soonKey)],
    ['Без срока', open.filter((t) => !t.dueDate)],
    ['Готово', mine.filter((t) => t.status === 'done')],
  ];
  groups.forEach(([, list]) => list.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.id - b.id));
  const head = pageHead('Мои задачи', 'Задачи, где вы исполнитель. Сначала просроченные, дальше по сроку.',
    h('button', { class: 'btn btn-primary', testid: 'new-task', onclick: () => openNewTask('todo', state.user.id) }, icon('plus'), 'Новая задача'));
  if (!mine.length) {
    return [head, h('div', { class: 'empty' }, h('b', { text: 'На вас пока ничего не назначено' }), 'Откройте доску и назначьте себя исполнителем или создайте задачу.')];
  }
  const out = [head];
  for (const [label, list] of groups) {
    if (!list.length) continue;
    out.push(h('h2', { class: 'section-title', style: 'margin-top:12px' }, label, h('span', { class: 'muted mono', text: list.length })));
    out.push(h('div', { class: 'list', testid: 'my-list' }, list.map((t) => h('a', {
      class: 'list-row', href: taskHref(t.id), style: 'text-decoration:none;color:inherit', testid: 'my-task',
    },
    statusIcon(t.status),
    h('div', { class: 'grow' }, h('div', { class: 't', text: t.title }), h('div', { class: 's', text: `#${t.id}, ${STATUS[t.status].label}` })),
    t.agentTask && t.run ? runChip(t.run.status) : null,
    h('span', { style: 'font-size:13px;white-space:nowrap;display:inline-flex' }, dueNode(t))))));
  }
  return out;
}

// ---------- Доска ----------
function visibleTasks() {
  const q = state.query.trim().toLowerCase();
  return state.tasks.filter((t) => {
    if (state.filter === 'mine' && t.assigneeId !== state.user.id) return false;
    if (state.filter === 'agent' && !t.agentTask) return false;
    if (q && !t.title.toLowerCase().includes(q) && String(t.id) !== q.replace('#', '')) return false;
    return true;
  });
}

function boardView() {
  const waiting = waitingReview();
  const head = pageHead('Доска', 'Все задачи по игре по колонкам. Карточки «Для агента» агент берёт сам, админ принимает результат.',
    h('button', { class: 'btn btn-primary', testid: 'new-task', onclick: () => openNewTask() }, icon('plus'), 'Новая задача'));
  head.classList.add('board-head');
  const seg = (id, label) => h('button', { 'aria-pressed': state.filter === id ? 'true' : 'false', onclick: () => { state.filter = id; renderPage(); } }, label);
  const search = h('input', {
    class: 'input', type: 'search', id: 'board-search', placeholder: 'Поиск по названию', 'aria-label': 'Поиск по названию', value: state.query,
    oninput: (e) => { state.query = e.target.value; renderBoardColumns(); },
    onkeydown: (e) => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; state.query = ''; renderBoardColumns(); } },
  });
  const colnav = h('div', { class: 'colnav', id: 'colnav', role: 'tablist', 'aria-label': 'Колонки доски' });
  const toolbar = h('div', { class: 'toolbar' },
    h('div', { class: 'segmented', role: 'group', 'aria-label': 'Фильтр задач' }, seg('all', 'Все'), seg('mine', 'Мои'), seg('agent', 'Агентские')),
    h('div', { class: 'search' }, icon('search'), search, h('span', { class: 'kbd', text: '/' })),
    colnav);
  const callout = waiting.length && state.prefs.hlReview ? h('div', { class: 'callout', role: 'status' },
    icon('clock', 18),
    h('b', { text: `${waiting.length} ${plural(waiting.length, 'работа агента ждёт', 'работы агента ждут', 'работ агента ждут')} ${isAdmin() ? 'вашего решения' : 'решения админа'}` }),
    h('a', { class: 'btn btn-sm', href: taskHref(waiting[0].id) }, isAdmin() ? 'Открыть и решить' : 'Посмотреть')) : null;
  const board = h('div', { class: 'board', testid: 'board', id: 'board' });
  const wrap = h('div', { class: 'board-wrap' }, h('div', { class: 'board-fade l' }), board, h('div', { class: 'board-fade r' }));
  return [head, toolbar, callout, wrap].filter(Boolean);
}

function renderBoardColumns() {
  const board = document.getElementById('board');
  if (!board) return;
  const scroll = board.scrollLeft;
  const focusedId = document.activeElement?.closest?.('.card')?.dataset.id;
  const tasks = visibleTasks();
  const filtered = state.filter !== 'all' || state.query.trim();
  board.replaceChildren(...STATUSES.map((s) => columnView(s, tasks.filter((t) => t.status === s.id), filtered)));
  board.scrollLeft = scroll;
  if (focusedId) board.querySelector(`.card[data-id="${focusedId}"]`)?.focus({ preventScroll: true });
  const colnav = document.getElementById('colnav');
  if (colnav) {
    colnav.replaceChildren(...STATUSES.map((s) => {
      const n = tasks.filter((t) => t.status === s.id).length;
      const w = s.id === 'review' && tasks.some((t) => t.status === 'review' && t.agentTask && t.run?.status === 'awaiting_review');
      return h('button', { role: 'tab', 'data-col': s.id, 'aria-label': `${s.label}, ${n}`, onclick: () => scrollToColumn(s.id) },
        h('span', { text: s.label }), h('span', { class: 'c', text: n }), w ? h('span', { class: 'w', title: 'Ждёт решения' }) : null);
    }));
  }
  updateColnav();
}

function scrollToColumn(id) {
  const board = document.getElementById('board');
  const col = board?.querySelector(`[data-testid="column-${id}"]`);
  if (!col) return;
  board.scrollTo({ left: col.offsetLeft - board.firstElementChild.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' });
}

function updateColnav() {
  const board = document.getElementById('board');
  const colnav = document.getElementById('colnav');
  if (!board || !colnav) return;
  const br = board.getBoundingClientRect();
  let current = null;
  for (const col of board.children) {
    const r = col.getBoundingClientRect();
    const visible = Math.min(r.right, br.right) - Math.max(r.left, br.left);
    const inView = visible > r.width * 0.6;
    const id = col.dataset.testid.replace('column-', '');
    colnav.querySelector(`[data-col="${id}"]`)?.classList.toggle('in-view', inView);
    if (inView && !current) current = id;
  }
  colnav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.col === current ? 'true' : 'false'));
  const wrap = board.parentElement;
  wrap.querySelector('.board-fade.l')?.classList.toggle('on', board.scrollLeft > 4);
  wrap.querySelector('.board-fade.r')?.classList.toggle('on', board.scrollLeft + board.clientWidth < board.scrollWidth - 4);
  if (window.innerWidth <= 720 && current) {
    const b = colnav.querySelector(`[data-col="${current}"]`);
    if (b) colnav.scrollLeft = Math.max(0, b.offsetLeft - 16);
  }
}

function bindBoardScroll() {
  const board = document.getElementById('board');
  if (!board) return;
  let raf = 0;
  board.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(updateColnav); }, { passive: true });
  // Shift + колёсико: горизонтальная прокрутка одинаково во всех браузерах.
  board.addEventListener('wheel', (e) => {
    if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { board.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });
  // Перетаскивание мышью по пустому месту доски.
  let pan = null;
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest('.card, button, a, input, select, textarea')) return;
    pan = { x: e.clientX, left: board.scrollLeft, id: e.pointerId, moved: false };
  });
  board.addEventListener('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    const dx = e.clientX - pan.x;
    if (!pan.moved && Math.abs(dx) > 4) { pan.moved = true; board.setPointerCapture(pan.id); board.classList.add('panning'); }
    if (pan.moved) board.scrollLeft = pan.left - dx;
  });
  const end = () => { if (pan?.moved) board.classList.remove('panning'); pan = null; };
  board.addEventListener('pointerup', end);
  board.addEventListener('pointercancel', end);
  requestAnimationFrame(updateColnav);
}

function columnView(s, tasks, filtered) {
  const waiting = s.id === 'review' && state.prefs.hlReview ? tasks.filter((t) => t.agentTask && t.run?.status === 'awaiting_review').length : 0;
  const cards = h('div', { class: 'cards', 'data-status': s.id });
  if (tasks.length) cards.append(...tasks.map(cardView));
  else cards.append(h('div', { class: 'empty-col' }, filtered ? 'Нет задач под фильтр' : s.empty));
  const canAdd = s.id !== 'review' && s.id !== 'done';
  const col = h('section', { class: `column${waiting ? ' attention' : ''}`, testid: `column-${s.id}`, 'aria-label': `${s.label}, ${tasks.length}` },
    h('header', { class: 'col-head' },
      statusIcon(s.id),
      h('h2', { text: s.label }),
      h('span', { class: 'col-count', text: tasks.length }),
      waiting ? h('span', { class: 'col-flag', title: 'Работа агента ждёт решения админа' }, icon('clock', 12), `ждёт ${waiting}`) : null,
      canAdd ? h('button', { class: 'icon-btn', 'aria-label': `Новая задача в колонке «${s.label}»`, title: 'Новая задача', onclick: () => openNewTask(s.id) }, icon('plus')) : null),
    cards);
  bindDrop(cards, col);
  return col;
}

function trackClasses(run) {
  return {
    running: ['active', '', ''],
    awaiting_review: ['done', 'done', 'wait'],
    approved: ['done', 'done', 'done'],
    rejected: ['done', 'done', 'bad'],
    failed: ['done', 'bad', ''],
  }[run?.status] || ['', '', ''];
}

function cardView(t) {
  const assignee = userById(t.assigneeId);
  const run = t.run;
  const waiting = t.agentTask && run?.status === 'awaiting_review' && state.prefs.hlReview;
  const mine = state.prefs.hlMine && t.assigneeId === state.user.id && t.status !== 'done';
  const card = h('article', {
    class: `card${waiting ? ' waiting' : ''}${mine && !waiting ? ' mine' : ''}`, testid: 'task-card', tabindex: '0', draggable: 'true',
    'data-id': t.id, 'aria-label': `${t.title}. ${STATUS[t.status].label}${assignee ? `, исполнитель ${assignee.name}` : ''}${t.dueDate ? `, срок ${fmtDue(t.dueDate)}` : ''}`,
    onclick: (e) => { if (!e.target.closest('.card-menu')) openTask(t.id); },
    onkeydown: (e) => cardKeys(e, card, t),
  });
  card.append(
    h('button', {
      class: 'icon-btn card-menu', 'aria-label': `Переместить «${t.title}»`, 'aria-haspopup': 'menu', tabindex: '-1',
      onclick: (e) => { e.stopPropagation(); openMoveMenu(e.currentTarget, t); },
    }, icon('more')),
    h('div', { class: 'card-top' }, statusIcon(t.status), h('h3', { class: 'card-title', testid: 'card-title', text: t.title })));
  const plain = t.description.split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*#/.test(l))
    .map((l) => l.replace(/^\s*([-*]|\d+[.)])\s+/, '').replace(/[*`>_]/g, '').trim())
    .join('; ');
  if (plain) card.append(h('p', { class: 'card-desc', text: plain }));
  if (t.agentTask) {
    card.append(h('div', { class: 'card-agent', testid: 'agent-badge' },
      runChip(run ? run.status : 'queued'),
      run?.costUsd != null ? h('span', { class: 'cost', title: 'Стоимость последнего прогона', text: money(run.costUsd) }) : null));
  }
  const meta = h('div', { class: 'card-meta' }, h('span', { class: 'id', text: `#${t.id}` }), dueNode(t));
  if (t.commentsCount) meta.append(h('span', { class: 'meta', testid: 'card-comments', title: 'Комментарии', 'aria-label': `${t.commentsCount} комментариев` }, icon('comment', 13), t.commentsCount));
  if (assignee) {
    const av = avatar(assignee);
    av.dataset.testid = 'card-assignee';
    meta.append(av);
  }
  card.append(meta);
  if (t.agentTask && run) card.append(h('div', { class: 'track', 'aria-hidden': 'true' }, trackClasses(run).map((c) => h('i', { class: c }))));
  bindDrag(card, t);
  return card;
}

// Клавиатура по карточкам: стрелки, Enter открывает, пробел или M открывает меню перемещения.
function cardKeys(e, card, t) {
  if (e.target !== card) return;
  const board = document.getElementById('board');
  const cols = [...board.querySelectorAll('.cards')];
  const ci = cols.indexOf(card.parentElement);
  const list = [...card.parentElement.querySelectorAll('.card')];
  const i = list.indexOf(card);
  let next = null;
  if (e.key === 'Enter') { e.preventDefault(); openTask(t.id); return; }
  if (e.key === ' ' || e.key === 'm' || e.key === 'ь') { e.preventDefault(); openMoveMenu(card.querySelector('.card-menu'), t); return; }
  if (e.key === 'ArrowDown') next = list[i + 1];
  else if (e.key === 'ArrowUp') next = list[i - 1];
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const step = e.key === 'ArrowRight' ? 1 : -1;
    for (let c = ci + step; c >= 0 && c < cols.length; c += step) {
      const other = [...cols[c].querySelectorAll('.card')];
      if (other.length) { next = other[Math.min(i, other.length - 1)]; break; }
    }
  } else return;
  e.preventDefault();
  if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); }
}

// ---------- Перетаскивание ----------
let dropLine = null;
function bindDrag(card, t) {
  card.addEventListener('dragstart', (e) => {
    state.dragging = t.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(t.id));
    dropLine = h('div', { class: 'drop-line', 'aria-hidden': 'true' });
    requestAnimationFrame(() => card.classList.add('dragging'));
  });
  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    dropLine?.remove();
    dropLine = null;
    document.querySelectorAll('.column.drop-target').forEach((c) => c.classList.remove('drop-target'));
    setTimeout(() => { state.dragging = null; }, 0);
  });
}

function bindDrop(cards, col) {
  col.addEventListener('dragover', (e) => {
    if (!state.dragging || !dropLine) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.column.drop-target').forEach((c) => c !== col && c.classList.remove('drop-target'));
    col.classList.add('drop-target');
    const siblings = [...cards.querySelectorAll('.card:not(.dragging)')];
    const next = siblings.find((c) => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2) || null;
    if (dropLine.parentNode === cards && dropLine.nextSibling === next) return;
    cards.insertBefore(dropLine, next);
  });
  col.addEventListener('drop', async (e) => {
    if (!state.dragging) return;
    e.preventDefault();
    const id = state.dragging;
    const status = cards.dataset.status;
    let position = 0;
    if (dropLine && dropLine.parentNode === cards) {
      for (const c of cards.children) {
        if (c === dropLine) break;
        if (c.classList.contains('card') && !c.classList.contains('dragging')) position += 1;
      }
    } else position = cards.querySelectorAll('.card:not(.dragging)').length;
    // Фильтр мог скрыть часть карточек: переводим позицию в позицию среди всех задач колонки.
    const visible = [...cards.querySelectorAll('.card:not(.dragging)')].map((c) => Number(c.dataset.id));
    const columnAll = state.tasks.filter((x) => x.status === status && x.id !== id).sort((a, b) => a.position - b.position);
    if (visible.length !== columnAll.length) {
      const prevId = visible[position - 1];
      position = prevId ? columnAll.findIndex((x) => x.id === prevId) + 1 : 0;
    }
    const dragged = document.querySelector(`.card[data-id="${id}"]`);
    if (dropLine && dragged) { dropLine.replaceWith(dragged); dropLine = null; }
    await moveTask(id, status, position);
  });
}

async function moveTask(id, status, position) {
  const t = state.tasks.find((x) => x.id === id);
  try {
    await api('POST', `/api/tasks/${id}/move`, position === undefined ? { status } : { status, position });
    if (t && t.status !== status) toast(`«${t.title}» перенесена в «${STATUS[status].label}»`);
  } catch (e) {
    toast(errorText(e), 'err');
  }
  await refresh(true);
}

// ---------- Меню ----------
let openMenuEl = null;
function closeMenu({ focus = true } = {}) {
  if (!openMenuEl) return;
  openMenuEl.trigger?.setAttribute('aria-expanded', 'false');
  openMenuEl.el.remove();
  const trig = openMenuEl.trigger;
  openMenuEl = null;
  if (focus && trig && document.contains(trig)) trig.focus({ preventScroll: true });
}
function showMenu(trigger, items, { origin } = {}) {
  closeMenu({ focus: false });
  const el = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (it === '-') { el.append(h('hr')); continue; }
    if (it.label && !it.onSelect) { el.append(h('div', { class: 'menu-label', text: it.label })); continue; }
    el.append(h('button', {
      role: 'menuitem', class: it.danger ? 'danger' : '', disabled: it.disabled, testid: it.testid, title: it.hint,
      onclick: async (e) => { e.stopPropagation(); closeMenu({ focus: false }); await it.onSelect(); },
    }, it.icon ? icon(it.icon) : null, h('span', { text: it.text })));
  }
  document.body.append(el);
  const r = trigger.getBoundingClientRect();
  const w = el.offsetWidth; const hgt = el.offsetHeight;
  const left = origin === 'bottom left' ? Math.min(window.innerWidth - w - 8, Math.max(8, r.left)) : Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
  let top = r.bottom + 4;
  if (top + hgt > window.innerHeight - 8) { top = Math.max(8, r.top - hgt - 4); el.style.setProperty('--origin', origin || 'bottom right'); }
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  trigger.setAttribute('aria-expanded', 'true');
  openMenuEl = { el, trigger };
  el.querySelector('button:not([disabled])')?.focus();
  el.addEventListener('keydown', (e) => {
    const btns = [...el.querySelectorAll('button:not([disabled])')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    if (e.key === 'Tab') { e.preventDefault(); closeMenu(); }
  });
}
document.addEventListener('click', (e) => { if (openMenuEl && !openMenuEl.el.contains(e.target) && !openMenuEl.trigger.contains(e.target)) closeMenu({ focus: false }); });

function moveOptions(t) {
  return STATUSES.map((s) => {
    const gate = t.agentTask && (t.status === 'review' || s.id === 'done');
    return { id: s.id, label: s.label, disabled: s.id === t.status || gate, gate };
  });
}
function openMoveMenu(trigger, t) {
  const items = [{ label: 'Переместить в' }];
  for (const o of moveOptions(t)) {
    items.push({ text: o.label, disabled: o.disabled, hint: o.gate ? 'Только через решение админа' : undefined, onSelect: () => moveTask(t.id, o.id) });
  }
  items.push('-', { text: 'Открыть карточку', onSelect: () => openTask(t.id) });
  showMenu(trigger, items);
}

// ---------- Палитра (Ctrl+K) и справка (?) ----------
let overlayEl = null;
function closeOverlay() {
  if (!overlayEl) return;
  const back = overlayEl.back;
  overlayEl.el.remove();
  overlayEl = null;
  if (back && document.contains(back)) back.focus({ preventScroll: true });
}
function openOverlay(dialog, label) {
  closeOverlay();
  const back = document.activeElement;
  const el = h('div', { class: 'overlay', onclick: (e) => { if (e.target === el) closeOverlay(); } });
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', label);
  el.append(dialog);
  document.body.append(el);
  overlayEl = { el, back };
}

function openPalette() {
  if (!state.user) return;
  closeSidebar();
  closeMenu({ focus: false });
  if (!state.runsLoaded) loadRuns().then(() => overlayEl?.refresh?.()).catch(() => {});
  const input = h('input', { class: 'palette-input', placeholder: 'Перейти к задаче, прогону или странице', 'aria-label': 'Поиск', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list', autocomplete: 'off' });
  const list = h('div', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
  const dialog = h('div', { class: 'dialog', testid: 'palette' }, input, list);
  let items = [];
  let sel = 0;
  const mark = () => {
    list.querySelectorAll('.palette-item').forEach((b, i) => b.setAttribute('aria-selected', i === sel ? 'true' : 'false'));
    input.setAttribute('aria-activedescendant', `pi-${sel}`);
    list.querySelector(`#pi-${sel}`)?.scrollIntoView({ block: 'nearest' });
  };
  const build = () => {
    const q = input.value.trim().toLowerCase().replace(/^#/, '');
    const pages = Object.entries(PAGES)
      .filter(([k]) => (k !== 'users' && k !== 'pipeline') || isAdmin())
      .map(([k, v]) => ({ group: 'Страницы', text: v, href: `#/${k}`, icon: k, key: '' }));
    const tasks = [...state.tasks, ...state.archived].map((t) => ({ group: 'Задачи', text: t.title, sub: `#${t.id}, ${t.archived ? 'архив' : STATUS[t.status].label}`, href: taskHref(t.id), status: t.status, key: String(t.id) }));
    const runs = state.runs.map((r) => ({ group: 'Прогоны', text: `Прогон ${r.id}: ${r.taskTitle || 'задача удалена'}`, sub: RUN[r.status]?.short, href: runHref(r.id), icon: 'agents', key: String(r.id) }));
    const match = (it) => !q || it.text.toLowerCase().includes(q) || it.key === q;
    items = [...pages.filter(match), ...tasks.filter(match).slice(0, 12), ...runs.filter(match).slice(0, 8)];
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.replaceChildren();
    if (!items.length) { list.append(h('div', { class: 'palette-empty', text: 'Ничего не найдено' })); return; }
    let group = '';
    items.forEach((it, i) => {
      if (it.group !== group) { group = it.group; list.append(h('div', { class: 'palette-group', text: group })); }
      list.append(h('button', {
        class: 'palette-item', role: 'option', id: `pi-${i}`, 'aria-selected': i === sel ? 'true' : 'false', tabindex: '-1',
        onclick: () => { closeOverlay(); go(it.href); },
        onmousemove: () => { if (sel !== i) { sel = i; mark(); } },
      }, it.status ? statusIcon(it.status) : icon(it.icon || 'file', 15), h('span', { text: it.text }), it.sub ? h('span', { class: 'sub', text: it.sub }) : null));
    });
    mark();
  };
  input.addEventListener('input', () => { sel = 0; build(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
    if (e.key === 'Enter' && items[sel]) { e.preventDefault(); const href = items[sel].href; closeOverlay(); go(href); }
  });
  openOverlay(dialog, 'Поиск и переход');
  overlayEl.refresh = build;
  build();
  input.focus();
}

function openHelp() {
  const rows = [
    [['Ctrl', 'K'], 'Перейти к задаче, прогону или странице'],
    [['/'], 'Поиск по доске'],
    [['N'], 'Новая задача'],
    [['←', '↑', '↓', '→'], 'Переход между карточками на доске'],
    [['Enter'], 'Открыть карточку'],
    [['Пробел'], 'Переместить карточку в другую колонку'],
    [['Esc'], 'Закрыть панель, меню или окно'],
    [['Ctrl', 'Enter'], 'Отправить комментарий'],
    [['?'], 'Эта справка'],
  ];
  const close = h('button', { class: 'icon-btn', 'aria-label': 'Закрыть', style: 'position:absolute;top:10px;right:10px', onclick: closeOverlay }, icon('close', 18));
  const dialog = h('div', { class: 'dialog', style: 'position:relative;max-width:480px', testid: 'help' },
    close,
    h('div', { class: 'help' }, h('h2', { text: 'Горячие клавиши' }),
      h('dl', null, rows.map(([keys, text]) => [h('dt', null, keys.map((k) => h('span', { class: 'kbd', text: k }))), h('dd', { text })])),
      h('p', { class: 'note', style: 'margin-top:16px', text: 'Колонки доски листаются колёсиком с Shift, перетаскиванием мышью по пустому месту, свайпом на телефоне или вкладками колонок над доской.' })));
  openOverlay(dialog, 'Горячие клавиши');
  close.focus();
}

// ---------- Панель ----------
let lastFocus = null;
function openPanel(p) {
  if (!state.panel) lastFocus = document.activeElement;
  state.panel = p;
  renderPanel();
}
function openNewTask(status = 'backlog', assigneeId = null) {
  if (state.route === 'tasks') { state.route = state.base; history.replaceState(null, '', `#/${state.base}`); }
  openPanel({ kind: 'new', status, assigneeId });
}

function renderPanel() {
  if (!shell) return;
  const el = shell.panel;
  const p = state.panel;
  if (!p) {
    if (el.classList.contains('open')) {
      el.classList.remove('open');
      el.setAttribute('aria-hidden', 'true');
      if (!shell.sidebar.classList.contains('open')) shell.scrim.classList.remove('open');
      setTimeout(() => { if (!state.panel) el.replaceChildren(); }, 220);
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    }
    return;
  }
  const wasOpen = el.classList.contains('open');
  el.classList.toggle('narrow', p.kind !== 'task');
  const views = { new: newTaskPanel, task: taskPanel, 'user-new': userNewPanel, 'user-password': userPasswordPanel };
  const body = el.querySelector('.panel-body');
  const scroll = body && p.keepScroll ? body.scrollTop : 0;
  el.replaceChildren(...views[p.kind](p));
  el.setAttribute('aria-label', p.kind === 'task' ? 'Карточка задачи' : 'Форма');
  el.setAttribute('aria-hidden', 'false');
  el.dataset.testid = p.kind === 'task' || p.kind === 'new' ? 'task-modal' : 'side-panel';
  if (p.keepScroll) { const b = el.querySelector('.panel-body'); if (b) b.scrollTop = scroll; p.keepScroll = false; }
  if (!wasOpen) {
    requestAnimationFrame(() => {
      el.classList.add('open');
      if (window.innerWidth <= 900) shell.scrim.classList.add('open');
      const f = el.querySelector('[data-autofocus]') || el.querySelector('.panel-head button');
      f?.focus({ preventScroll: true });
    });
  }
}

function panelHead(crumbItems, ...buttons) {
  const nav = h('nav', { class: 'crumbs', 'aria-label': 'Хлебные крошки' });
  crumbItems.forEach((it, i) => {
    if (i) nav.append(h('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }));
    nav.append(it.href ? h('a', { href: it.href, text: it.text }) : h('span', { class: 'here', text: it.text }));
  });
  return h('header', { class: 'panel-head' }, nav, buttons,
    h('button', { class: 'icon-btn', 'aria-label': 'Закрыть', title: 'Закрыть (Esc)', testid: 'task-close', onclick: closePanel }, icon('close', 18)));
}

function autoGrow(ta, max = 0) {
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${max ? Math.min(max, ta.scrollHeight) : ta.scrollHeight}px`; };
  requestAnimationFrame(fit);
  ta.addEventListener('input', fit);
  return ta;
}

function assigneeSelect(value, testid) {
  const sel = h('select', { class: 'select', testid, id: 'f-assignee' },
    h('option', { value: '', text: 'Не назначен' }),
    state.users.filter((u) => u.active || u.id === value).map((u) =>
      h('option', { value: String(u.id), text: u.role === 'agent' ? `${u.name} (служебная учётка)` : u.id === state.user.id ? `${u.name} (вы)` : u.name })));
  sel.value = value == null ? '' : String(value);
  return sel;
}

function newTaskPanel(p) {
  const err = h('div', { class: 'error-text', testid: 'task-error', role: 'alert' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'task-save' }, 'Создать задачу');
  const title = autoGrow(h('textarea', {
    class: 'title-input', rows: '1', placeholder: 'Название задачи', testid: 'task-title', 'aria-label': 'Название задачи', 'data-autofocus': true,
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } },
  }));
  const status = h('select', { class: 'select', id: 'f-status', testid: 'move-select' }, STATUSES.map((s) => h('option', { value: s.id, text: s.label })));
  status.value = p.status;
  const assignee = assigneeSelect(p.assigneeId ?? null, 'task-assignee');
  const due = h('input', { class: 'input', type: 'date', id: 'f-due', testid: 'task-due' });
  const agent = h('input', { type: 'checkbox', testid: 'task-agent', id: 'f-agent' });
  const desc = h('textarea', { class: 'textarea', id: 'f-desc', testid: 'task-description', rows: '6', placeholder: 'Что сделать и как проверить. Для агента опишите критерии готовности списком.' });
  const form = h('form', {
    testid: 'task-form', style: 'display:contents',
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      save.disabled = true;
      try {
        const { task } = await api('POST', '/api/tasks', {
          title: title.value, description: desc.value, status: status.value,
          assigneeId: assignee.value ? Number(assignee.value) : null,
          dueDate: due.value || null, agentTask: agent.checked,
        });
        toast('Задача создана');
        state.panel = null;
        await refresh(true);
        openTask(task.id);
      } catch (ex) {
        err.textContent = errorText(ex);
        save.disabled = false;
      }
    },
  },
  h('div', { class: 'panel-body' },
    title,
    h('div', { class: 'props' },
      h('label', { class: 'prop', for: 'f-status' }, h('span', { text: 'Статус' }), status),
      h('label', { class: 'prop', for: 'f-assignee' }, h('span', { text: 'Исполнитель' }), assignee),
      h('label', { class: 'prop', for: 'f-due' }, h('span', { text: 'Срок' }), due),
      h('div', { class: 'prop' }, h('span', { text: 'Кто делает' }), h('label', { class: 'check', for: 'f-agent' }, agent, 'Задача для агента'))),
    h('label', { class: 'field', for: 'f-desc' }, h('span', { text: 'Описание' }), desc),
    err),
  h('footer', { class: 'panel-foot' },
    h('button', { class: 'btn btn-ghost', type: 'button', onclick: closePanel }, 'Отмена'),
    save));
  return [panelHead([{ text: PAGES[state.base] || 'Доска', href: `#/${state.base}` }, { text: 'Новая задача' }]), form];
}

const taskSig = (d) => JSON.stringify([d.task.updatedAt, d.task.status, d.task.archived, d.comments.length, d.runs.map((r) => [r.id, r.status])]);

function taskPanel(p) {
  const d = p.data;
  if (!d) {
    return [panelHead([{ text: PAGES[state.base] || 'Доска', href: `#/${state.base}` }, { text: `Задача ${p.id}` }]),
      h('div', { class: 'panel-body' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton', style: 'margin-top:12px;height:180px' }))];
  }
  const t = d.task;
  const draft = (p.draft ??= {});
  const err = h('div', { class: 'error-text', testid: 'task-error', role: 'alert' });
  const hint = h('span', { class: 'hint', text: 'Изменения сохраняются кнопкой «Сохранить»' });
  const reset = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', hidden: true, onclick: () => { p.draft = {}; p.dirty = false; renderPanel(); } }, 'Отменить');
  const save = h('button', { class: 'btn btn-primary btn-sm', type: 'button', testid: 'task-save', disabled: true }, 'Сохранить');

  let title; let assignee; let due; let agent; let desc;
  const markDirty = () => {
    const dirty = title.value !== t.title || desc.value !== t.description
      || (assignee.value ? Number(assignee.value) : null) !== t.assigneeId
      || (due.value || null) !== t.dueDate || agent.checked !== t.agentTask;
    p.dirty = dirty;
    save.disabled = !dirty;
    reset.hidden = !dirty;
    hint.textContent = dirty ? 'Есть несохранённые изменения' : 'Изменения сохраняются кнопкой «Сохранить»';
    hint.classList.toggle('dirty', dirty);
    Object.assign(draft, { title: title.value, description: desc.value, assignee: assignee.value, due: due.value, agent: agent.checked });
  };
  title = autoGrow(h('textarea', {
    class: 'title-input', rows: '1', testid: 'task-title', 'aria-label': 'Название задачи', value: draft.title ?? t.title, disabled: t.archived,
    oninput: markDirty,
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!save.disabled) save.click(); } },
  }));
  const status = h('select', {
    class: 'select', id: 'f-status', testid: 'move-select', disabled: t.archived,
    onchange: async () => { await moveTask(t.id, status.value); },
  }, moveOptions(t).map((o) => h('option', { value: o.id, disabled: o.gate && o.id !== t.status, text: o.label })));
  status.value = t.status;
  assignee = assigneeSelect(t.assigneeId, 'task-assignee');
  if (draft.assignee !== undefined) assignee.value = draft.assignee;
  assignee.addEventListener('change', markDirty);
  assignee.disabled = t.archived;
  due = h('input', { class: 'input', type: 'date', id: 'f-due', testid: 'task-due', value: draft.due ?? (t.dueDate || ''), oninput: markDirty, disabled: t.archived });
  agent = h('input', { type: 'checkbox', testid: 'task-agent', id: 'f-agent', checked: draft.agent ?? t.agentTask, onchange: markDirty, disabled: t.archived });
  desc = autoGrow(h('textarea', {
    class: 'textarea', id: 'f-desc', testid: 'task-description', rows: '3', value: draft.description ?? t.description,
    placeholder: 'Добавьте описание: что сделать и как проверить.', oninput: markDirty, disabled: t.archived,
  }), 200);
  save.addEventListener('click', async () => {
    err.textContent = '';
    save.disabled = true;
    try {
      await api('PATCH', `/api/tasks/${t.id}`, {
        title: title.value, description: desc.value,
        assigneeId: assignee.value ? Number(assignee.value) : null,
        dueDate: due.value || null, agentTask: agent.checked,
      });
      p.draft = {};
      p.dirty = false;
      toast('Изменения сохранены');
      await refresh(true);
    } catch (e) {
      err.textContent = errorText(e);
      save.disabled = false;
    }
  });
  if (Object.keys(draft).length) requestAnimationFrame(markDirty);

  const archiveBtn = t.archived
    ? h('button', { class: 'btn btn-sm', testid: 'unarchive-btn', onclick: () => setArchived(t, false) }, icon('undo', 14), 'Вернуть из архива')
    : h('button', { class: 'icon-btn', testid: 'archive-btn', 'aria-label': 'В архив', title: 'В архив', onclick: () => setArchived(t, true) }, icon('archive', 17));
  const moveBtn = t.archived ? null : h('button', { class: 'icon-btn', 'aria-label': 'Переместить', title: 'Переместить', 'aria-haspopup': 'menu', onclick: (e) => openMoveMenu(e.currentTarget, t) }, icon('more', 17));

  const body = h('div', { class: 'panel-body', testid: 'task-form' },
    title,
    h('div', { class: 'props' },
      h('label', { class: 'prop', for: 'f-status' }, h('span', { text: 'Статус' }), status),
      h('label', { class: 'prop', for: 'f-assignee' }, h('span', { text: 'Исполнитель' }), assignee),
      h('label', { class: 'prop', for: 'f-due' }, h('span', { text: dueState(t) === 'overdue' ? 'Срок (прошёл)' : 'Срок' }), due),
      h('div', { class: 'prop' }, h('span', { text: 'Кто делает' }), h('label', { class: 'check', for: 'f-agent' }, agent, 'Задача для агента'))),
    t.agentTask && t.status === 'review' ? h('p', { class: 'note', style: 'margin:-6px 0 14px', text: 'Карточка на проверке: дальше её двигает только решение админа.' }) : null,
    h('label', { class: 'field', for: 'f-desc' }, h('span', { text: 'Описание' }), desc),
    t.archived ? null : h('div', { class: 'save-row' }, hint, reset, save),
    err,
    (t.agentTask || d.runs.length) ? agentSection(t, d.runs) : null,
    activitySection(t, d));

  return [
    panelHead([{ text: PAGES[state.base] || 'Доска', href: `#/${state.base}` }, { text: `Задача ${t.id}${t.archived ? ', в архиве' : ''}` }], moveBtn, archiveBtn),
    body,
    composeBar(t, p),
  ];
}

async function setArchived(t, archived) {
  try {
    await api('POST', `/api/tasks/${t.id}/${archived ? 'archive' : 'unarchive'}`);
    toast(archived ? 'Задача отправлена в архив' : 'Задача возвращена на доску');
    if (archived && state.panel?.kind === 'task') { state.panel.dirty = false; go(`#/${state.base}`); }
    await refresh(true);
  } catch (e) { toast(errorText(e), 'err'); }
}

// ---------- Доказательства работы агента ----------
function parseTests(out) {
  const txt = String(out || '');
  const num = (re) => { const m = re.exec(txt); return m ? Number(m[1]) : null; };
  return { tests: num(/^# tests (\d+)/m), pass: num(/^# pass (\d+)/m), fail: num(/^# fail (\d+)/m) };
}
function reviewerVerdict(run, steps) {
  const st = steps?.find((s) => s.kind === 'verdict');
  if (st) return st.meta.verdict;
  const m = /Вердикт[^\n]*?\b(pass|fail)\b/i.exec(run.summary || '');
  return m ? m[1].toLowerCase() : null;
}
/** Строки проверок: { ok: true|false|null, text, val, sub } */
function checkRows(run, steps) {
  const rows = [];
  const tp = parseTests(run.checksOutput);
  if (tp.tests != null || run.checksPassed != null) {
    const ok = tp.fail != null ? tp.fail === 0 : run.checksPassed;
    rows.push({ ok, text: 'Тесты в копии игры', val: tp.tests != null ? `${tp.pass} из ${tp.tests}` : ok ? 'прошли' : 'упали' });
  } else rows.push({ ok: null, text: 'Тесты в копии игры', val: 'не запускалось' });
  const v = reviewerVerdict(run, steps);
  rows.push({ ok: v ? v === 'pass' : null, text: 'Независимый ревьюер', val: v === 'pass' ? 'согласен' : v === 'fail' ? 'есть замечания' : 'не запускалось', notes: !!v });
  const touched = (run.changedFiles || []).some((f) => f.path.startsWith('tests/contract/'));
  rows.push({ ok: !touched, text: 'Защищённые тесты tests/contract', val: touched ? 'изменены' : 'не тронуты' });
  if (run.status === 'awaiting_review') rows.push({ ok: null, text: 'Копия не менялась после ревью', val: 'сверит сервер при «Принять»' });
  else if (run.status === 'approved') rows.push({ ok: true, text: 'Копия не менялась после ревью', val: 'совпала при приёмке' });
  rows.push({ ok: null, text: 'Проверка в браузере', val: 'не запускалось', sub: 'Агент игру не открывает. Вживую посмотреть можно после «Принять».' });
  return rows;
}
function checksList(rows, onNotes) {
  return h('ul', { class: 'checks', testid: 'run-checks' }, rows.map((r) => h('li', null,
    h('span', { class: r.ok === true ? 'ok' : r.ok === false ? 'bad' : 'na', role: 'img', 'aria-label': r.ok === true ? 'пройдено' : r.ok === false ? 'не пройдено' : 'нет данных' },
      icon(r.ok === true ? 'check' : r.ok === false ? 'x' : 'minus', 16)),
    h('span', null, r.text, r.notes && onNotes ? h('button', { class: 'link', style: 'font-size:12.5px;margin-left:6px', onclick: onNotes }, 'замечания') : null,
      r.sub ? h('span', { class: 'sub', text: r.sub }) : null),
    h('span', { class: `val${r.ok === null ? ' na' : ''}`, text: r.val }))));
}
function approveBlockReason(run, rows) {
  if (!run.changedFiles.length) return 'Агент не изменил ни одного файла: принимать нечего.';
  if (rows.some((r) => r.ok === false)) return 'Есть непройденные проверки: верните работу агенту с комментарием.';
  return '';
}

function decisionBlock(t, run, rows) {
  if (!isAdmin()) {
    return h('div', { class: 'box-sec approve', testid: 'review-box' },
      h('div', { class: 'waiting-note' }, icon('clock', 18), 'Ждёт решения админа'),
      h('p', { class: 'rev', style: 'margin-top:6px', text: 'Работа прошла тесты и ревьюера. Принять или вернуть её может только админ.' }));
  }
  const n = run.changedFiles.length;
  const blocked = approveBlockReason(run, rows);
  const err = h('div', { class: 'error-text', testid: 'review-error', role: 'alert' });
  const reason = h('textarea', { class: 'textarea', testid: 'reject-reason', rows: '2', style: 'min-height:64px;margin-top:12px', placeholder: 'Комментарий к возврату: что исправить агенту. Уйдёт в следующий прогон.', 'aria-label': 'Комментарий к возврату' });
  const approve = h('button', { class: 'btn btn-ok btn-lg', testid: 'approve-btn', disabled: !!blocked, title: blocked || undefined }, icon('check', 18), 'Принять');
  const reject = h('button', { class: 'btn btn-danger btn-lg', testid: 'reject-btn' }, icon('undo', 18), 'Вернуть с комментарием');
  approve.addEventListener('click', async () => {
    err.textContent = ''; approve.disabled = true; reject.disabled = true;
    try {
      await api('POST', `/api/tasks/${t.id}/approve`);
      toast(`Принято: ${n} ${plural(n, 'файл перенесён', 'файла перенесены', 'файлов перенесено')} в игру`);
      await refresh(true);
    } catch (e) { err.textContent = errorText(e); approve.disabled = !!blocked; reject.disabled = false; }
  });
  reject.addEventListener('click', async () => {
    err.textContent = '';
    if (!reason.value.trim()) { err.textContent = FIELD_ERRORS.reason; reason.focus(); return; }
    approve.disabled = true; reject.disabled = true;
    try {
      await api('POST', `/api/tasks/${t.id}/reject`, { reason: reason.value });
      toast('Возвращено агенту, карточка в «К работе»');
      await refresh(true);
    } catch (e) { err.textContent = errorText(e); approve.disabled = !!blocked; reject.disabled = false; }
  });
  return h('div', { class: 'box-sec approve', testid: 'review-box' },
    h('p', { class: 'what' }, h('b', { text: 'Принять' }), ` перенесёт ${n} ${plural(n, 'файл', 'файла', 'файлов')} из копии в живую игру, карточка уйдёт в «Готово».`),
    h('p', { class: 'rev', text: 'Отменить из трекера нельзя: прежние версии файлов сохраняются в резервной копии прогона. «Вернуть» игру не трогает.' }),
    reason, err,
    h('div', { class: 'decision-row' }, approve, reject),
    blocked ? h('p', { class: 'blocked-why' }, icon('alert', 14), blocked) : null);
}

function runStatsLine(run) {
  const turns = run.developer || run.reviewer ? `${run.developer?.turns ?? '—'} / ${run.reviewer?.turns ?? '—'}` : run.turns ?? '—';
  return h('div', { class: 'stats-line' },
    h('span', null, 'время ', h('b', { text: duration(runDuration(run)) })),
    h('span', { title: run.developer ? 'Ходы разработчика / ревьюера' : 'Ходы всего' }, 'ходы ', h('b', { text: turns })),
    h('span', { testid: 'run-cost' }, 'стоимость ', h('b', { text: money(run.costUsd) })),
    h('span', null, 'файлов ', h('b', { text: run.changedFiles?.length ?? 0 })),
    run.model ? h('span', { testid: 'run-model' }, h('b', { text: run.model })) : null);
}

function runControls(t, run) {
  if (!isAdmin()) return null;
  if (run?.status === 'running' && state.pipeline.running) {
    return h('button', { class: 'btn btn-danger btn-sm', testid: 'stop-agent-btn', onclick: stopAgent }, icon('stop', 14), 'Остановить');
  }
  if (t && t.agentTask && t.status === 'todo' && !t.archived && !agentRunning()) {
    return h('button', { class: 'btn btn-sm', testid: 'rerun-btn', onclick: () => runAgent(t.id) }, icon('play', 14), run ? 'Запустить снова' : 'Запустить агента');
  }
  return null;
}
async function runAgent(taskId) {
  try {
    await api('POST', '/api/pipeline/run', taskId ? { taskId } : {});
    toast(taskId ? 'Агент запущен по этой карточке' : 'Агент запущен. Он возьмёт первую карточку из очереди.');
    await refresh(true);
  } catch (e) { toast(errorText(e), 'err'); }
}
async function stopAgent() {
  try {
    const r = await api('POST', '/api/pipeline/stop');
    toast(r.runs?.length ? `Агент остановлен, прогон ${r.runs.join(', ')} закрыт` : 'Агент остановлен');
    await refresh(true);
  } catch (e) { toast(errorText(e), 'err'); }
}

function agentSection(t, runs) {
  const run = runs.at(-1);
  const sec = h('section', { class: 'section', testid: 'runs-section' },
    h('h3', { class: 'section-title' }, icon('agents', 16), 'Работа агента',
      runs.length ? h('span', { class: 'muted', text: `${runs.length} ${plural(runs.length, 'прогон', 'прогона', 'прогонов')}` }) : null));
  if (!run) {
    sec.append(h('div', { class: 'box' }, h('div', { class: 'box-sec' },
      h('div', { class: 'run-head' }, runChip('queued'), h('span', { class: 'grow' }), runControls(t, null)),
      h('p', { class: 'note', style: 'margin-top:8px', text: t.status === 'todo'
        ? 'Агент возьмёт карточку при следующем запуске.'
        : 'Агент берёт только карточки «Для агента» из колонки «К работе».' }))));
    return sec;
  }
  const brief = state.runs.find((r) => r.id === run.id);
  if (brief) { run.developer ??= brief.developer; run.reviewer ??= brief.reviewer; }
  const rows = checkRows(run);
  const box = h('div', { class: 'box', testid: 'run' });
  box.append(h('div', { class: 'box-sec' },
    h('div', { class: 'run-head' },
      runChip(run.status, { lg: true, testid: 'run-status' }),
      h('span', { class: 'note', text: `прогон ${run.id}${runs.length > 1 ? `, попытка ${runs.length}` : ''}` }),
      h('span', { class: 'grow' }),
      runControls(t, run),
      h('a', { class: 'btn btn-sm', href: runHref(run.id), testid: 'run-log-link' }, 'Журнал по шагам')),
    runStatsLine(run)));
  if (run.status === 'awaiting_review') box.append(decisionBlock(t, run, rows));
  if (run.status !== 'running') box.append(h('div', { class: 'box-sec' }, h('h4', null, 'Проверки'), checksList(rows, () => go(runHref(run.id)))));
  if (run.summary) {
    box.append(h('div', { class: 'box-sec' },
      h('details', { class: 'collapsible' },
        h('summary', null, h('span', { class: 'chev' }, icon('chevron', 14)), h('h4', { style: 'margin:0' }, 'Отчёт агента')),
        h('div', { class: 'report', testid: 'run-summary', style: 'margin-top:8px' }, renderMarkdown(run.summary)))));
  }
  if (run.changedFiles.length) box.append(h('div', { class: 'box-sec', testid: 'diff-view' }, filesBlock(run)));
  if (runs.length > 1) {
    box.append(h('div', { class: 'box-sec' },
      h('h4', null, 'Прошлые прогоны'),
      h('div', { style: 'display:grid;gap:2px' },
        runs.slice(0, -1).reverse().map((r) => h('a', { class: 'list-row', href: runHref(r.id), style: 'padding:4px 0;min-height:36px;border:0;text-decoration:none;color:inherit' },
          runChip(r.status), h('span', { class: 'grow note', text: `прогон ${r.id}, ${fmtDateTime(r.startedAt)}` }), h('span', { class: 'mono note', text: money(r.costUsd) }))))));
  }
  sec.append(box);
  return sec;
}

function filesBlock(run) {
  const totals = h('span', { class: 'fstat' });
  const files = h('div', { class: 'files', testid: 'run-files' }, run.changedFiles.map((f) => fileView(run, f)));
  loadDiff(run.id).then((data) => {
    let add = 0; let del = 0;
    for (const f of data.files) {
      const st = diffStats(diffLines(f.before, f.after));
      add += st.add; del += st.del;
      const sum = files.querySelector(`[data-path="${CSS.escape(f.path)}"] .fstat`);
      if (sum) sum.replaceChildren(h('span', { class: 'a', text: `+${st.add}` }), h('span', { class: 'd', text: `−${st.del}` }));
    }
    totals.replaceChildren(h('span', { class: 'a', text: `+${add}` }), h('span', { class: 'd', text: `−${del}` }));
  }).catch(() => {});
  return [h('h4', null, 'Изменения по файлам', h('span', { class: 'mono', style: 'font-weight:400', text: run.changedFiles.length }), totals), files];
}

function loadDiff(runId) {
  if (!state.diffCache.has(runId)) {
    const pr = api('GET', `/api/runs/${runId}/diff`);
    pr.catch(() => state.diffCache.delete(runId));
    state.diffCache.set(runId, pr);
  }
  return state.diffCache.get(runId);
}

const fileAnchor = (runId, path) => `file-${runId}-${path.replace(/[^\w]/g, '_')}`;
function fileView(run, f) {
  const slash = f.path.lastIndexOf('/');
  const holder = h('div', { class: 'diff' }, h('div', { class: 'diff-loading', text: 'Загружаю изменения…' }));
  let loaded = false;
  const det = h('details', { class: 'file', testid: 'diff-file', 'data-path': f.path, id: fileAnchor(run.id, f.path) },
    h('summary', null,
      h('span', { class: 'chev' }, icon('chevron', 14)),
      h('span', { class: 'file-path', title: f.path }, slash > 0 ? h('span', { class: 'dir', text: f.path.slice(0, slash + 1) }) : null, f.path.slice(slash + 1)),
      h('span', { class: `ftag ${f.status}`, text: FILE_STATUS[f.status] || f.status }),
      h('span', { class: 'fstat' })),
    holder);
  det.addEventListener('toggle', async () => {
    if (!det.open || loaded) return;
    loaded = true;
    try {
      const data = await loadDiff(run.id);
      holder.replaceChildren(diffTable(data.files.find((x) => x.path === f.path)));
    } catch (e) {
      loaded = false;
      holder.replaceChildren(h('div', { class: 'diff-loading', text: errorText(e) }));
    }
  });
  return det;
}
function revealFile(runId, path) {
  const el = document.getElementById(fileAnchor(runId, path));
  if (!el) return;
  el.open = true;
  el.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function diffTable(file) {
  if (!file) return h('div', { class: 'diff-loading', text: 'Файл не найден в копии прогона.' });
  const lines = diffLines(file.before, file.after);
  if (!lines.some((l) => l.type !== 'same')) return h('div', { class: 'diff-loading', text: 'Содержимое не изменилось.' });
  const tbody = h('tbody');
  const row = (l) => h('tr', { class: l.type },
    h('td', { class: 'ln', text: l.a ?? '' }), h('td', { class: 'ln', text: l.b ?? '' }),
    h('td', { class: 'sign', text: l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' ' }),
    h('td', { class: 'code', text: l.text || ' ' }));
  for (const seg of foldContext(lines)) {
    if (seg.kind === 'lines') { tbody.append(...seg.lines.map(row)); continue; }
    const fold = h('tr', { class: 'fold' }, h('td', { colspan: '4' },
      h('button', { type: 'button', onclick: () => fold.replaceWith(...seg.lines.map(row)) },
        `Показать ${seg.lines.length} ${plural(seg.lines.length, 'неизменённую строку', 'неизменённые строки', 'неизменённых строк')}`)));
    tbody.append(fold);
  }
  return h('table', { 'aria-label': `Изменения в ${file.path}` }, tbody);
}

// ---------- Активность: комментарии и события ----------
function activitySection(t, d) {
  const events = [];
  const creator = userById(t.createdBy);
  events.push({ at: t.createdAt, kind: 'sys', icon: 'plus', node: [`${creator ? creator.name : 'Кто-то'} создал(а) задачу`] });
  for (const r of d.runs) {
    events.push({ at: r.startedAt, kind: 'sys', icon: 'agents', node: ['Агент взял карточку, ', h('a', { href: runHref(r.id), text: `прогон ${r.id}` })] });
    if (r.finishedAt) events.push({ at: r.finishedAt, kind: 'sys', icon: RUN[r.status]?.icon === 'spinner' ? 'clock' : RUN[r.status]?.icon || 'check', node: [`Прогон ${r.id}: ${(RUN[r.status]?.short || '').toLowerCase()}${r.costUsd != null ? `, ${money(r.costUsd)}` : ''}`] });
  }
  for (const c of d.comments) events.push({ at: c.createdAt, kind: 'comment', c });
  events.sort((a, b) => String(a.at).localeCompare(String(b.at)));

  const list = h('div', { class: 'feed', testid: 'comments-list' });
  for (const e of events) {
    if (e.kind === 'sys') {
      list.append(h('div', { class: 'sys' }, h('span', { class: 'ic' }, icon(e.icon, 14)),
        h('span', null, e.node, h('time', { datetime: e.at, text: fmtDateTime(e.at) }))));
      continue;
    }
    const c = e.c;
    const author = userById(c.authorId) || { id: c.authorId, name: c.authorName || 'Неизвестно', role: 'member' };
    const long = c.body.length > 420 || c.body.split('\n').length > 8;
    const ev = h('div', { class: `event${long ? ' long' : ''}`, testid: 'comment' },
      avatar(author, { lg: true }),
      h('div', { style: 'min-width:0' },
        h('div', { class: 'event-head' }, h('b', { text: author.name }), h('time', { datetime: c.createdAt, text: fmtDateTime(c.createdAt) })),
        h('div', { class: 'event-body' }, renderMarkdown(c.body)),
        long ? h('button', { class: 'more-btn', type: 'button', onclick: (ev2) => { ev.classList.toggle('expanded'); ev2.currentTarget.textContent = ev.classList.contains('expanded') ? 'Свернуть' : 'Показать полностью'; } }, 'Показать полностью') : null));
    list.append(ev);
  }
  return h('section', { class: 'section', testid: 'comments-section' },
    h('h3', { class: 'section-title' }, icon('comment', 16), 'Активность', h('span', { class: 'muted', text: d.comments.length ? `${d.comments.length} ${plural(d.comments.length, 'комментарий', 'комментария', 'комментариев')}` : 'комментариев нет' })),
    list);
}

function composeBar(t, p) {
  const err = h('div', { class: 'error-text', role: 'alert' });
  const send = h('button', { class: 'btn btn-primary', type: 'button', testid: 'comment-submit', 'aria-label': 'Отправить комментарий' }, icon('send', 15), 'Отправить');
  const input = autoGrow(h('textarea', {
    class: 'textarea', testid: 'comment-input', placeholder: 'Написать комментарий', title: 'Ctrl+Enter отправляет', 'aria-label': 'Комментарий', value: p.comment || '', rows: '1',
    oninput: () => { p.comment = input.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send.click(); } },
  }), 160);
  send.addEventListener('click', async () => {
    err.textContent = '';
    if (!input.value.trim()) { err.textContent = FIELD_ERRORS.body; input.focus(); return; }
    send.disabled = true;
    try {
      await api('POST', `/api/tasks/${t.id}/comments`, { body: input.value });
      p.comment = '';
      await refresh(true);
      const b = shell.panel.querySelector('.panel-body');
      if (b) b.scrollTop = b.scrollHeight;
      shell.panel.querySelector('[data-testid="comment-input"]')?.focus();
    } catch (e) { err.textContent = errorText(e); send.disabled = false; }
  });
  return h('div', { class: 'panel-compose' }, err, h('div', { class: 'row' }, input, send));
}

// ---------- Агенты ----------
function agentsView() {
  const runs = state.runs;
  const queue = state.tasks.filter((t) => t.status === 'todo' && t.agentTask);
  const waiting = waitingReview();
  const finished = runs.filter((r) => r.finishedAt);
  const approved = runs.filter((r) => r.status === 'approved').length;
  const returned = runs.filter((r) => r.status === 'rejected' || r.status === 'failed').length;
  const total = runs.reduce((s, r) => s + (r.costUsd || 0), 0);
  const avg = finished.length ? finished.reduce((s, r) => s + runDuration(r), 0) / finished.length : NaN;
  const running = agentRunning();

  const stateLine = h('span', { class: `runner-state${running ? ' on' : ''}`, testid: 'runner-state' },
    running ? h('span', { class: 'live-dot' }) : icon('dashed', 14),
    running
      ? `Агент работает${state.pipeline.startedAt ? ` с ${fmtDateTime(state.pipeline.startedAt).replace(/^сегодня, /, '')}` : ''}`
      : queue.length ? `В очереди ${queue.length} ${plural(queue.length, 'карточка', 'карточки', 'карточек')}` : 'Очередь пуста');
  const controls = isAdmin() ? [
    running && state.pipeline.running ? h('button', { class: 'btn btn-danger', testid: 'stop-agent-btn', onclick: stopAgent }, icon('stop', 14), 'Остановить') : null,
    h('button', {
      class: 'btn btn-primary', testid: 'run-agent-btn', disabled: running || !queue.length,
      title: running ? 'Агент уже работает' : !queue.length ? 'Нет карточек «Для агента» в колонке «К работе»' : undefined,
      onclick: (e) => { e.currentTarget.disabled = true; runAgent(null); },
    }, icon('play', 14), 'Запустить агента'),
  ] : [];
  const head = pageHead('Агенты',
    'Агент берёт карточку «Для агента» из колонки «К работе», правит копию игры, проходит тесты и независимого ревьюера. В игру правка попадает, только когда админ её примет.',
    stateLine, ...controls);

  const steps = [
    ['Карточка', 'В «К работе» с флажком «Для агента»'],
    ['Разработчик', 'Правит копию игры, живая игра не трогается'],
    ['Тесты', 'node --test в копии, без модели'],
    ['Ревьюер', 'Отдельный агент только читает и выносит вердикт'],
    ['Админ', 'Смотрит доказательства, принимает или возвращает'],
  ];
  const flow = h('ol', { class: 'flow', 'aria-label': 'Как работает конвейер' },
    steps.map(([tt, dd], i) => h('li', null, h('div', { class: 'n', text: `шаг ${i + 1}` }), h('div', { class: 't', text: tt }), h('div', { class: 'd', text: dd }))));
  const stat = (v, k) => h('div', { class: 'stat' }, h('div', { class: 'v', text: v }), h('div', { class: 'k', text: k }));
  const stats = h('div', { class: 'stats', testid: 'runs-stats' },
    stat(runs.length, plural(runs.length, 'прогон', 'прогона', 'прогонов')),
    stat(approved, 'принято'),
    stat(returned, 'возвращено или не прошло'),
    stat(money(total), 'общая стоимость'),
    stat(duration(avg), 'в среднем на прогон'));

  const out = [head];
  if (waiting.length) {
    out.push(h('div', { class: 'callout', role: 'status' }, icon('clock', 18),
      h('b', { text: `${waiting.length} ${plural(waiting.length, 'работа ждёт', 'работы ждут', 'работ ждут')} ${isAdmin() ? 'вашего решения' : 'решения админа'}` }),
      h('a', { class: 'btn btn-sm', href: runHref(waiting[0].run.id) }, 'Открыть прогон')));
  }
  out.push(flow, stats);
  if (!runs.length) {
    out.push(h('div', { class: 'empty', testid: 'runs-feed' }, h('b', { text: 'Прогонов пока нет' }),
      queue.length ? 'Нажмите «Запустить агента», он возьмёт первую карточку из очереди.' : 'Создайте задачу с флажком «Для агента» в колонке «К работе».'));
    return out;
  }
  const feed = h('div', { class: 'runs', testid: 'runs-feed', role: 'table', 'aria-label': 'Прогоны' },
    h('div', { class: 'runs-head', role: 'row' },
      h('span', { text: 'Прогон' }), h('span', { text: 'Карточка' }), h('span', { text: 'Итог' }),
      h('span', { class: 'c-turns', title: 'Ходы разработчика / ревьюера', text: 'Ходы' }), h('span', { text: 'Стоимость' }),
      h('span', { class: 'c-dur', text: 'Время' }), h('span', { class: 'r', text: 'Начат' })));
  for (const r of runs) {
    const turns = r.developer || r.reviewer ? `${r.developer?.turns ?? '—'} / ${r.reviewer?.turns ?? '—'}` : (r.turns ?? '—');
    feed.append(h('a', { class: 'run-row', role: 'row', href: runHref(r.id), testid: 'run-row', 'aria-label': `Прогон ${r.id}: ${r.taskTitle || 'задача удалена'}, ${RUN[r.status]?.short}` },
      h('span', { class: 'rid', text: `#${r.id}` }),
      h('span', { class: 'title', text: r.taskTitle || 'Задача удалена' }),
      h('span', null, runChip(r.status)),
      h('span', { class: 'cell c-turns' }, h('b', { text: turns })),
      h('span', { class: 'cell' }, h('b', { text: money(r.costUsd) })),
      h('span', { class: 'cell c-dur', text: duration(runDuration(r)) }),
      h('span', { class: 'cell r', text: fmtDateTime(r.startedAt) })));
  }
  out.push(h('h2', { class: 'section-title', style: 'margin-bottom:10px', text: 'Лента прогонов' }), feed);
  return out;
}

// ---------- Страница прогона ----------
const STEP_TEXT = {
  start: () => 'Старт: копия игры создана',
  attempt: (s) => `Попытка ${s.meta.attempt ?? ''}`.trim(),
  prompt: (s) => (s.role === 'developer' ? 'Разработчик получил задание' : 'Ревьюер получил работу на проверку'),
  answer: (s) => (s.role === 'developer' ? 'Разработчик закончил правки' : 'Ревьюер ответил'),
  checks: (s) => (s.meta.passed ? 'Тесты зелёные' : 'Тесты не прошли'),
  verdict: (s) => (s.meta.verdict === 'pass' ? 'Ревьюер согласен' : 'Ревьюер нашёл замечания'),
  submit: (s) => (s.meta.passed ? 'Сдано на проверку админу' : 'Сдано с непройденными проверками'),
  result: () => 'Итог прогона',
};
const STEP_ICON = { start: 'play', attempt: 'undo', prompt: 'file', answer: 'code', checks: 'check', verdict: 'eye', submit: 'send', result: 'check', error: 'alert', note: 'file' };
function stepBodyNode(s) {
  if (!s.body) return null;
  const fenced = /~~~~\n([\s\S]*?)\n~~~~/.exec(s.body);
  const inner = fenced ? fenced[1] : s.body;
  const head = fenced ? s.body.slice(0, fenced.index).trim() : '';
  const wrap = (node) => (head && s.kind !== 'prompt' ? h('div', null, h('p', { class: 'note', style: 'margin:0 0 8px', text: head }), node) : node);
  if (s.kind === 'answer' && s.role === 'developer') return wrap(renderMarkdown(inner));
  if (s.kind === 'answer' && s.role === 'reviewer') {
    try { const v = JSON.parse(inner); return wrap(h('div', { class: 'verdict-notes', text: `Вердикт: ${v.verdict === 'pass' ? 'согласен' : 'есть замечания'}\n\n${v.notes || ''}` })); } catch { /* текст как есть */ }
  }
  if (s.kind === 'verdict') return h('div', { class: 'verdict-notes', text: inner.trim() || 'Без замечаний.' });
  if (s.kind === 'checks') return wrap(h('pre', { class: 'pre-out', text: inner.split('\n').slice(-60).join('\n') }));
  if (s.kind === 'prompt') return h('pre', { class: 'pre-out', text: s.body });
  return renderMarkdown(s.body);
}
function stepMeta(s) {
  if (s.kind === 'answer') {
    const m = s.meta;
    return [m.turns != null ? `${m.turns} ${plural(m.turns, 'ход', 'хода', 'ходов')}` : null, m.costUsd != null ? money(m.costUsd) : null,
      m.durationS != null ? duration(m.durationS * 1000) : null, m.exitCode ? `код выхода ${m.exitCode}` : null].filter(Boolean).join(', ');
  }
  if (s.kind === 'checks' && s.meta.tests != null) return `${s.meta.pass} из ${s.meta.tests}${s.meta.fail ? `, упало ${s.meta.fail}` : ''}`;
  return '';
}
function stepState(s) {
  if (s.kind === 'checks') return s.meta.passed ? 'ok' : 'bad';
  if (s.kind === 'verdict') return s.meta.verdict === 'pass' ? 'ok' : 'bad';
  if (s.kind === 'submit') return s.meta.passed ? 'ok' : 'bad';
  if (s.kind === 'answer' && s.meta.exitCode) return 'bad';
  if (s.kind === 'error') return 'bad';
  if (s.role === 'developer') return 'dev';
  if (s.role === 'reviewer') return 'rev';
  return '';
}

function runView() {
  const d = state.runDetail;
  if (!d || d.run.id !== state.routeId) {
    return [crumbs([{ text: 'Агенты', href: '#/agents' }, { text: `Прогон ${state.routeId}` }]), h('div', { class: 'skeleton', style: 'height:120px' }), h('div', { class: 'skeleton', style: 'height:320px;margin-top:12px' })];
  }
  const run = d.run;
  const task = state.tasks.find((x) => x.id === run.taskId) || state.archived.find((x) => x.id === run.taskId) || null;
  const steps = d.steps;
  const rows = checkRows(run, steps);
  const verdictId = 'step-verdict';
  const showNotes = () => {
    const el = document.getElementById(verdictId);
    if (!el) return;
    const det = el.querySelector('details');
    if (det) det.open = true;
    el.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  const nextAfterReturn = (run.status === 'rejected' || run.status === 'failed') && d.nextRunId;

  const head = h('div', null,
    crumbs([{ text: 'Агенты', href: '#/agents' }, { text: `Прогон ${run.id}` }]),
    h('h1', { class: 'run-title', text: run.taskTitle || 'Задача удалена' }),
    h('div', { class: 'run-head' },
      runChip(run.status, { lg: true, testid: 'run-status' }),
      h('span', { class: 'note', text: `прогон ${run.id}, попытка ${d.attempt} из ${d.taskRuns.length}, начат ${fmtDateTime(run.startedAt)}` })),
    runStatsLine(run),
    h('div', { class: 'run-links' },
      h('a', { class: 'btn btn-sm', href: taskHref(run.taskId), testid: 'run-task-link' }, icon('board', 14), 'Карточка задачи'),
      d.prevRunId ? h('a', { class: 'btn btn-sm btn-ghost', href: runHref(d.prevRunId) }, icon('back', 14), `Прошлая попытка, прогон ${d.prevRunId}`) : null,
      d.nextRunId ? h('a', { class: 'btn btn-sm btn-ghost', href: runHref(d.nextRunId) }, nextAfterReturn ? `Повторный прогон ${d.nextRunId}` : `Следующая попытка, прогон ${d.nextRunId}`, icon('chevron', 14)) : null,
      runControls(task, run)));

  const timeline = h('ol', { class: 'timeline', testid: 'run-steps', 'aria-label': 'Шаги прогона' });
  if (!steps.length) {
    timeline.append(h('li', { class: 'tl' }, h('span', { class: 'ic' }, icon('file', 13)),
      h('div', { class: 'tl-row' }, h('span', { class: 'what', text: 'Журнал этого прогона не найден' }))));
  }
  const fileLinks = () => h('div', { class: 'files-inline' }, run.changedFiles.map((f) => h('button', { class: 'file-link', onclick: () => revealFile(run.id, f.path) }, f.path)));
  steps.forEach((s, i) => {
    const st = stepState(s);
    const body = stepBodyNode(s);
    const label = (STEP_TEXT[s.kind] || (() => s.title))(s);
    const meta = stepMeta(s);
    const row = [h('span', { class: 'what', text: label }), meta ? h('span', { class: 'm', text: meta }) : null, h('time', { datetime: s.at, text: fmtClock(s.at) })];
    const li = h('li', { class: `tl ${st}`, id: s.kind === 'verdict' ? verdictId : `step-${i}` }, h('span', { class: 'ic' }, icon(STEP_ICON[s.kind] || 'file', 13)));
    if (body) {
      const inner = h('div', { class: 'tl-body' }, body);
      if (s.kind === 'submit' && run.changedFiles.length) inner.append(fileLinks());
      const det = h('details', null, h('summary', null, h('span', { class: 'chev' }, icon('chevron', 13)), row), inner);
      if (st === 'bad') det.open = true;
      li.append(det);
    } else {
      li.append(h('div', { class: 'tl-row' }, row));
    }
    timeline.append(li);
  });

  const main = h('div', { style: 'min-width:0' },
    h('h2', { class: 'section-title' }, 'Что делал агент, по шагам', h('span', { class: 'muted', text: 'промпты, ответы, тесты, вердикт' })),
    timeline,
    run.changedFiles.length ? h('section', { class: 'section', testid: 'diff-view' }, h('div', { class: 'box' }, h('div', { class: 'box-sec' }, filesBlock(run)))) : null);

  const aside = h('aside', { class: 'run-aside' });
  if (run.status === 'awaiting_review' && task) aside.append(h('div', { class: 'box' }, decisionBlock(task, run, rows)));
  aside.append(h('div', { class: 'box' }, h('div', { class: 'box-sec' }, h('h4', null, 'Проверки'), checksList(rows, showNotes))));
  if (run.changedFiles.length) {
    aside.append(h('div', { class: 'box' }, h('div', { class: 'box-sec' }, h('h4', null, 'Изменённые файлы'),
      h('div', { style: 'display:grid;gap:4px' }, run.changedFiles.map((f) => h('button', {
        class: 'file-link', style: 'text-align:left;display:flex;gap:8px;align-items:center;padding:4px 6px', onclick: () => revealFile(run.id, f.path),
      }, h('span', { class: `ftag ${f.status}`, text: FILE_STATUS[f.status] }), f.path))))));
  }
  if (run.calls?.length) {
    aside.append(h('div', { class: 'box' }, h('div', { class: 'box-sec' }, h('h4', null, 'Вызовы модели'),
      h('div', { class: 'calls' }, run.calls.map((c) => h('div', null,
        h('span', { text: c.role === 'developer' ? 'разработчик' : 'ревьюер' }),
        h('span', { text: `${c.turns} ${plural(c.turns, 'ход', 'хода', 'ходов')}, ${duration(c.durationMs)}` }),
        h('span', { class: 'r', text: money(c.costUsd) })))))));
  }
  return [head, h('div', { class: 'run-layout', style: 'margin-top:24px' }, main, aside)];
}

// ---------- Архив ----------
function archiveView() {
  const head = pageHead('Архив', 'Задачи, убранные с доски. Их можно открыть и вернуть.');
  if (!state.archived.length) {
    return [head, h('div', { class: 'empty', testid: 'archive-list' }, h('b', { text: 'Архив пуст' }), 'Отправить задачу в архив можно из её карточки.')];
  }
  return [head, h('div', { class: 'list', testid: 'archive-list' },
    state.archived.map((t) => h('div', { class: 'list-row', testid: 'archived-task' },
      statusIcon(t.status),
      h('a', { class: 'linklike grow', href: taskHref(t.id), style: 'text-decoration:none' },
        h('div', { class: 't', text: t.title }),
        h('div', { class: 's', text: `#${t.id}, ${STATUS[t.status].label}, в архиве с ${fmtDateTime(t.updatedAt)}` })),
      avatar(userById(t.assigneeId)),
      h('button', { class: 'btn btn-sm', testid: 'unarchive-btn', onclick: () => setArchived(t, false) }, icon('undo', 14), 'Вернуть'))))];
}

// ---------- Пользователи ----------
function usersView() {
  const head = pageHead('Пользователи', 'Кто работает в трекере. Админ управляет ролями и доступом, агент это служебная учётка конвейера.',
    h('button', { class: 'btn btn-primary', testid: 'user-create', onclick: () => openPanel({ kind: 'user-new' }) }, icon('plus'), 'Новый пользователь'));
  const tbody = h('tbody');
  for (const u of state.users) {
    const self = u.id === state.user.id;
    const menuBtn = u.role !== 'agent' ? h('button', {
      class: 'icon-btn', 'aria-label': `Действия: ${u.name}`, 'aria-haspopup': 'menu', testid: 'user-menu',
      onclick: (e) => {
        e.stopPropagation();
        showMenu(e.currentTarget, [
          { text: u.role === 'admin' ? 'Сделать участником' : 'Сделать админом', icon: 'shield', testid: 'user-role-change', disabled: self, hint: self ? 'Свою роль менять нельзя' : undefined,
            onSelect: () => patchUser(u, { role: u.role === 'admin' ? 'member' : 'admin' }, u.role === 'admin' ? `${u.name} теперь участник` : `${u.name} теперь админ`) },
          { text: 'Сбросить пароль', icon: 'key', testid: 'user-reset-password', onSelect: () => openPanel({ kind: 'user-password', user: u }) },
          '-',
          { text: u.active ? 'Отключить' : 'Включить', icon: 'power', danger: u.active, testid: 'user-toggle-active', disabled: self, hint: self ? 'Себя отключить нельзя' : undefined,
            onSelect: () => patchUser(u, { active: !u.active }, u.active ? `${u.name} отключён и больше не войдёт` : `${u.name} снова может входить`) },
        ]);
      },
    }, icon('more')) : h('span', { class: 'note', style: 'font-size:12px', text: 'служебная' });
    tbody.append(h('tr', { class: u.active ? '' : 'inactive', testid: 'user-row' },
      h('td', null, h('div', { class: 'who' }, avatar(u, { lg: true }),
        h('div', null, h('div', { class: 'n', testid: 'user-name', text: self ? `${u.name} (вы)` : u.name }), h('div', { class: 'l', testid: 'user-login', text: u.login })))),
      h('td', { class: 'c-role' }, h('span', { class: `badge ${u.role}`, testid: 'user-role' }, u.role === 'admin' ? icon('shield', 12) : u.role === 'agent' ? icon('agents', 12) : icon('my', 12), ROLE[u.role])),
      h('td', { class: 'c-state' }, h('span', { class: `badge ${u.active ? 'on' : 'off'}` }, icon(u.active ? 'check' : 'minus', 12), u.active ? 'Активен' : 'Отключён')),
      h('td', { class: 'actions' }, menuBtn)));
  }
  return [head, h('div', { class: 'table', testid: 'users-table' },
    h('table', null,
      h('thead', null, h('tr', null, h('th', { text: 'Пользователь' }), h('th', { text: 'Роль' }), h('th', { text: 'Доступ' }), h('th', null, h('span', { class: 'sr-only', text: 'Действия' })))),
      tbody))];
}

async function patchUser(u, body, okText) {
  try {
    await api('PATCH', `/api/users/${u.id}`, body);
    toast(okText);
    await loadUsers();
    renderPage();
  } catch (e) { toast(errorText(e), 'err'); }
}

function userNewPanel() {
  const err = h('div', { class: 'error-text', testid: 'user-create-error', role: 'alert' });
  const name = h('input', { class: 'input', id: 'u-name', testid: 'user-name-input', autocomplete: 'off', 'data-autofocus': true, placeholder: 'Например, Дана' });
  const login = h('input', { class: 'input', id: 'u-login', testid: 'user-login-input', autocomplete: 'off', placeholder: 'dana' });
  const pass = h('input', { class: 'input', id: 'u-pass', type: 'password', testid: 'user-password', autocomplete: 'new-password', placeholder: 'Не короче 6 символов' });
  const role = h('select', { class: 'select', id: 'u-role', testid: 'user-role-select' },
    h('option', { value: 'member', text: 'Участник: работает с доской' }), h('option', { value: 'admin', text: 'Админ: плюс пользователи и приёмка' }));
  const save = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'user-create-submit' }, 'Создать пользователя');
  const form = h('form', {
    testid: 'user-create-form', style: 'display:contents',
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = ''; save.disabled = true;
      try {
        const { user } = await api('POST', '/api/users', { login: login.value, name: name.value, password: pass.value, role: role.value });
        toast(`${user.name} добавлен(а), логин ${user.login}`);
        await loadUsers();
        state.panel = null; renderPanel(); renderPage();
      } catch (ex) { err.textContent = errorText(ex); save.disabled = false; }
    },
  },
  h('div', { class: 'panel-body' }, h('div', { class: 'form-grid' },
    h('label', { class: 'field', for: 'u-name' }, h('span', { text: 'Имя' }), name),
    h('label', { class: 'field', for: 'u-login' }, h('span', { text: 'Логин для входа' }), login),
    h('label', { class: 'field', for: 'u-pass' }, h('span', { text: 'Пароль' }), pass),
    h('label', { class: 'field', for: 'u-role' }, h('span', { text: 'Роль' }), role),
    err)),
  h('footer', { class: 'panel-foot' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: closePanel }, 'Отмена'), save));
  return [panelHead([{ text: 'Пользователи', href: '#/users' }, { text: 'Новый пользователь' }]), form];
}

function userPasswordPanel(p) {
  const err = h('div', { class: 'error-text', role: 'alert' });
  const pass = h('input', { class: 'input', id: 'u-newpass', type: 'password', testid: 'user-password', autocomplete: 'new-password', 'data-autofocus': true, placeholder: 'Не короче 6 символов' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'user-reset-submit' }, 'Сохранить пароль');
  const form = h('form', {
    style: 'display:contents',
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = ''; save.disabled = true;
      try {
        await api('PATCH', `/api/users/${p.user.id}`, { password: pass.value });
        toast(`Пароль для ${p.user.name} изменён`);
        state.panel = null; renderPanel();
      } catch (ex) { err.textContent = errorText(ex); save.disabled = false; }
    },
  },
  h('div', { class: 'panel-body' }, h('div', { class: 'form-grid' },
    h('p', { class: 'note', text: `Новый пароль для ${p.user.name} (${p.user.login}). Старый перестанет работать.` }),
    h('label', { class: 'field', for: 'u-newpass' }, h('span', { text: 'Новый пароль' }), pass),
    err)),
  h('footer', { class: 'panel-foot' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: closePanel }, 'Отмена'), save));
  return [panelHead([{ text: 'Пользователи', href: '#/users' }, { text: 'Сброс пароля' }]), form];
}

// ---------- Конвейер (админ) ----------
function pipelineView() {
  const c = state.pipelineConfig;
  const running = agentRunning();
  const head = pageHead('Конвейер', 'Лимиты агентов, токен и расход. Запуск и остановка тоже здесь.',
    running && state.pipeline.running ? h('button', { class: 'btn btn-danger', testid: 'stop-agent-btn', onclick: stopAgent }, icon('stop', 14), 'Остановить') : null,
    h('button', { class: 'btn btn-primary', disabled: running, onclick: () => runAgent(null) }, icon('play', 14), 'Запустить агента'));
  if (!c) return [head, h('div', { class: 'skeleton', style: 'height:200px' })];
  const row = (k, v, sub) => h('li', null, h('span', { class: 'na' }, icon('minus', 16)), h('span', null, k, sub ? h('span', { class: 'sub', text: sub }) : null), h('span', { class: 'val', text: v }));
  const role = (name, r) => h('div', null, h('span', { text: name }), h('span', { text: `${r.calls} ${plural(r.calls, 'вызов', 'вызова', 'вызовов')}, ${r.turns} ${plural(r.turns, 'ход', 'хода', 'ходов')}, ${duration(r.durationMs)}` }), h('span', { class: 'r', text: money(r.costUsd) }));
  const sec = (title, ...kids) => h('section', { class: 'box', style: 'margin-bottom:12px' }, h('div', { class: 'box-sec' }, h('h2', { class: 'section-title', text: title }), kids));
  return [head,
    sec('Состояние',
      h('p', { class: `runner-state${running ? ' on' : ''}`, style: 'margin:0' }, running ? h('span', { class: 'live-dot' }) : icon('dashed', 14),
        running ? `Агент работает${c.runner.startedAt ? ` с ${fmtDateTime(c.runner.startedAt)}` : ''}` : 'Агент не запущен')),
    sec('Лимиты прогона',
      h('ul', { class: 'checks' },
        row('Модель', c.limits.model),
        row('Ходов на вызов модели', String(c.limits.maxTurns)),
        row('Попыток разработчика', String(c.limits.maxAttempts), 'Вторая попытка получает замечания тестов и ревьюера'),
        row('Таймаут тестов', `${c.limits.checksTimeoutS} с`),
        row('Прогонов одновременно', String(c.limits.parallelRuns))),
      h('p', { class: 'note', style: 'margin-top:8px', text: 'Значения по умолчанию раннера pipeline/run.mjs. Меняются флагами запуска, из интерфейса не редактируются.' })),
    sec('Токен агента',
      h('ul', { class: 'checks' },
        h('li', null, h('span', { class: c.agent?.tokenSet ? 'ok' : 'bad' }, icon(c.agent?.tokenSet ? 'check' : 'x', 16)), h('span', { text: 'Токен выдан' }), h('span', { class: 'val', text: c.agent?.tokenSet ? 'да' : 'нет' })),
        row('Где лежит', c.agent?.tokenFile || '—', 'Раннер читает его сам. В интерфейсе токен не показывается.'),
        row('Как хранится на сервере', 'только хеш sha256'),
        row('Учётка', c.agent ? `${c.agent.name}, ${c.agent.active ? 'активна' : 'отключена'}` : '—'))),
    sec('Расход',
      h('div', { class: 'calls' }, role('разработчик', c.cost.developer), role('ревьюер', c.cost.reviewer),
        h('div', { style: 'border-top:1px solid var(--line);padding-top:6px' }, h('span', { text: 'всего' }), h('span', { text: `${c.cost.runs} ${plural(c.cost.runs, 'прогон', 'прогона', 'прогонов')}` }), h('span', { class: 'r', text: money(c.cost.totalUsd) }))),
      h('p', { class: 'note', style: 'margin-top:8px', text: 'Источник: .pipeline/ledger.jsonl, строка на каждый вызов модели.' })),
  ];
}

// ---------- Настройки ----------
function settingsView() {
  const u = state.user;
  const sec = (title, text, ...kids) => h('section', { class: 'box', style: 'margin-bottom:12px' }, h('div', { class: 'box-sec' },
    h('h2', { class: 'section-title', style: 'margin-bottom:4px', text: title }), text ? h('p', { class: 'note', style: 'margin-bottom:12px', text }) : h('div', { style: 'height:8px' }), kids));

  const nameErr = h('div', { class: 'error-text', role: 'alert' });
  const name = h('input', { class: 'input', id: 's-name', value: u.name, autocomplete: 'name', testid: 'settings-name' });
  const saveName = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'settings-name-save' }, 'Сохранить имя');
  const profile = h('form', {
    class: 'form-grid',
    onsubmit: async (e) => {
      e.preventDefault(); nameErr.textContent = ''; saveName.disabled = true;
      try {
        const { user } = await api('PATCH', '/api/me', { name: name.value });
        state.user = user; await loadUsers(); toast('Имя сохранено'); renderSidebar();
      } catch (ex) { nameErr.textContent = errorText(ex); }
      saveName.disabled = false;
    },
  },
  h('label', { class: 'field', for: 's-name' }, h('span', { text: 'Имя' }), name),
  h('div', { class: 'props', style: 'margin:0' },
    h('div', { class: 'prop' }, h('span', { text: 'Логин' }), h('div', { class: 'mono', style: 'min-height:36px;display:flex;align-items:center', text: u.login })),
    h('div', { class: 'prop' }, h('span', { text: 'Роль' }), h('div', { style: 'min-height:36px;display:flex;align-items:center' }, h('span', { class: `badge ${u.role}`, text: ROLE[u.role] })))),
  nameErr, h('div', null, saveName));

  const pErr = h('div', { class: 'error-text', role: 'alert', testid: 'settings-password-error' });
  const oldP = h('input', { class: 'input', id: 's-old', type: 'password', autocomplete: 'current-password' });
  const newP = h('input', { class: 'input', id: 's-new', type: 'password', autocomplete: 'new-password', placeholder: 'Не короче 6 символов' });
  const repP = h('input', { class: 'input', id: 's-rep', type: 'password', autocomplete: 'new-password' });
  const savePass = h('button', { class: 'btn btn-primary', type: 'submit', testid: 'settings-password-save' }, 'Сменить пароль');
  const password = h('form', {
    class: 'form-grid',
    onsubmit: async (e) => {
      e.preventDefault(); pErr.textContent = '';
      if (newP.value !== repP.value) { pErr.textContent = 'Новый пароль и повтор не совпадают.'; repP.focus(); return; }
      savePass.disabled = true;
      try {
        await api('POST', '/api/me/password', { oldPassword: oldP.value, newPassword: newP.value });
        oldP.value = ''; newP.value = ''; repP.value = '';
        toast('Пароль изменён. Другие сеансы закрыты.');
      } catch (ex) { pErr.textContent = errorText(ex); }
      savePass.disabled = false;
    },
  },
  h('label', { class: 'field', for: 's-old' }, h('span', { text: 'Текущий пароль' }), oldP),
  h('div', { class: 'props', style: 'margin:0' },
    h('label', { class: 'prop field', for: 's-new' }, h('span', { text: 'Новый пароль' }), newP),
    h('label', { class: 'prop field', for: 's-rep' }, h('span', { text: 'Повтор нового' }), repP)),
  pErr, h('div', null, savePass));

  const pref = (key, value) => { state.prefs[key] = value; savePrefs(); toast('Сохранено в этом браузере'); };
  const choice = (type, key, value, label, sub) => h('label', { class: 'check', style: 'align-items:flex-start;padding:4px 0' },
    h('input', type === 'radio'
      ? { type: 'radio', name: key, value, checked: state.prefs[key] === value, onchange: () => pref(key, value), style: 'margin-top:2px' }
      : { type: 'checkbox', checked: !!state.prefs[key], onchange: (e) => pref(key, e.target.checked), style: 'margin-top:2px', testid: `pref-${key}` }),
    h('span', null, label, sub ? h('span', { class: 'note', style: 'display:block', text: sub }) : null));
  const home = h('select', { class: 'select', id: 's-home', style: 'max-width:280px', onchange: (e) => pref('home', e.target.value) },
    h('option', { value: 'board', text: 'Доска' }), h('option', { value: 'my', text: 'Мои задачи' }));
  home.value = state.prefs.home;

  return [
    pageHead('Настройки', 'Профиль и пароль хранятся на сервере, вид интерфейса и подсветка в этом браузере.'),
    sec('Профиль', null, profile),
    sec('Пароль', 'После смены пароля другие сеансы закрываются, этот остаётся.', password),
    sec('Интерфейс', null,
      h('div', { class: 'label', text: 'Плотность доски' }),
      h('div', { role: 'radiogroup', 'aria-label': 'Плотность доски', style: 'margin-bottom:12px' },
        choice('radio', 'density', 'normal', 'Обычная', 'Описание карточки в одну строку'),
        choice('radio', 'density', 'compact', 'Компактная', 'Только название и метки, больше карточек на экране')),
      h('label', { class: 'field', for: 's-home', style: 'margin-bottom:12px' }, h('span', { text: 'Страница после входа' }), home),
      choice('checkbox', 'reduceMotion', null, 'Меньше анимации', 'Панели открываются без движения. Системная настройка учитывается всегда.')),
    sec('Уведомления', 'Подсветка на доске и в списках.',
      choice('checkbox', 'hlMine', null, 'Подсвечивать мои задачи', 'Синяя полоса слева у карточек, где вы исполнитель'),
      choice('checkbox', 'hlReview', null, 'Подсвечивать работу, которая ждёт приёмки', 'Янтарная полоса у карточки, плашка над доской и отметка у колонки')),
  ];
}

// ---------- Обновление ----------
async function refresh(force = false) {
  if (!state.user) return;
  try {
    const pipeSig = JSON.stringify(state.pipeline);
    const page = state.route === 'tasks' ? state.base : state.route;
    const [tasksChanged, , runsChanged] = await Promise.all([
      loadTasks(),
      page === 'archive' || force ? loadArchived() : null,
      page === 'agents' || page === 'runs' || force ? loadRuns() : false,
      loadPipeline(),
      page === 'pipeline' && isAdmin() ? loadPipelineConfig() : null,
    ]);
    let runChanged = false;
    if (state.route === 'runs') {
      const before = JSON.stringify(state.runDetail?.run);
      await loadRunDetail(state.routeId).catch(() => {});
      runChanged = before !== JSON.stringify(state.runDetail?.run);
    }
    const changed = force || tasksChanged || runsChanged || runChanged || pipeSig !== JSON.stringify(state.pipeline);
    if (changed && state.user) {
      renderSidebar();
      const typing = document.activeElement?.matches?.('.page input, .page textarea, .page select');
      if (state.dragging || openMenuEl || overlayEl) { /* не мешаем перетаскиванию, меню и окнам */ }
      else if (page === 'board' && typing) renderBoardColumns();
      else if (page === 'settings' && !force) { /* форма настроек не перерисовывается под рукой */ }
      else if (force || !typing) renderPage();
    }
    const p = state.panel;
    if (p?.kind === 'task' && p.id && state.user) {
      const d = await api('GET', `/api/tasks/${p.id}`);
      const sig = taskSig(d);
      if (force || sig !== p.sig) {
        p.sig = sig;
        p.data = d;
        const typing = shell.panel.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
        if (force || (!p.dirty && !typing)) { p.keepScroll = true; renderPanel(); }
      }
    }
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) console.warn('обновление не удалось', e);
  }
}

async function onRoute() {
  if (!state.user) return;
  let { route, id } = parseHash();
  if (!route) { route = state.prefs.home === 'my' ? 'my' : 'board'; history.replaceState(null, '', `#/${route}`); }
  if ((route === 'users' || route === 'pipeline') && !isAdmin()) { route = 'board'; history.replaceState(null, '', '#/board'); }
  closeMenu({ focus: false });
  closeOverlay();
  closeSidebar();
  const prevPage = state.route === 'tasks' ? state.base : state.route;
  if (BASE_ROUTES.includes(route)) state.base = route;
  else if (route === 'runs') state.base = 'agents';
  else if (route === 'tasks' && !BASE_ROUTES.includes(state.base)) state.base = 'board';
  state.route = route;
  state.routeId = id;
  const page = route === 'tasks' ? state.base : route;
  const loaders = [];
  if (page === 'archive' || route === 'tasks') loaders.push(loadArchived());
  if (route === 'tasks' && !state.runsLoaded) loaders.push(loadRuns());
  if (page === 'agents' || page === 'runs') loaders.push(loadRuns(), loadPipeline());
  if (page === 'users') loaders.push(loadUsers());
  if (page === 'pipeline') loaders.push(loadPipelineConfig());
  if (route === 'runs') {
    if (state.runDetail?.run.id !== id) state.runDetail = null;
    renderSidebar(); renderPage();
    loaders.push(loadRunDetail(id).catch((e) => toast(errorText(e), 'err')));
  }
  await Promise.all(loaders.map((p) => p.catch(() => {})));
  if (!state.user) return;
  renderSidebar();
  if (prevPage !== page || route === 'runs' || !shell.page.childNodes.length) {
    renderPage();
    window.scrollTo(0, 0);
  }

  if (route === 'tasks') {
    if (state.panel?.kind !== 'task' || state.panel.id !== id) {
      openPanel({ kind: 'task', id, data: null });
      try {
        const d = await api('GET', `/api/tasks/${id}`);
        if (state.panel?.id === id) { state.panel.data = d; state.panel.sig = taskSig(d); renderPanel(); }
      } catch (e) {
        toast(errorText(e), 'err');
        state.panel = null; renderPanel();
      }
    }
  } else if (state.panel?.kind === 'task') {
    state.panel = null;
    renderPanel();
  }
}

// ---------- Клавиатура ----------
const isTyping = (el) => el && (el.matches?.('input, textarea, select') || el.isContentEditable);
document.addEventListener('keydown', (e) => {
  if (!state.user) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); if (overlayEl) closeOverlay(); else openPalette(); return; }
  if (e.key === 'Escape') {
    if (openMenuEl) { closeMenu(); return; }
    if (overlayEl) { closeOverlay(); return; }
    if (shell?.sidebar.classList.contains('open')) { closeSidebar(); shell.scrim.classList.remove('open'); return; }
    if (state.panel) { closePanel(); return; }
    return;
  }
  if (overlayEl || openMenuEl || isTyping(document.activeElement) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) { e.preventDefault(); openHelp(); return; }
  if (e.code === 'Slash' || e.key === '/') {
    e.preventDefault();
    const s = document.getElementById('board-search');
    if (s) s.focus(); else openPalette();
    return;
  }
  if (e.code === 'KeyN') { e.preventDefault(); openNewTask(); return; }
  if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key) && !document.activeElement?.closest?.('.card, .panel, .menu, .colnav, .segmented')) {
    const first = document.querySelector('#board .card');
    if (first) { e.preventDefault(); first.focus(); }
  }
});
window.addEventListener('hashchange', onRoute);
window.addEventListener('resize', () => updateColnav());

let pollTimer = null;
async function boot() {
  try {
    await Promise.all([loadUsers(), loadTasks(), loadPipeline()]);
  } catch { /* 401 уже отрисует вход */ }
  if (!state.user) return;
  state.route = '';
  buildShell();
  await onRoute();
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
}

(async function start() {
  applyPrefs();
  try {
    const { user } = await api('GET', '/api/auth/me');
    state.user = user;
    await boot();
  } catch {
    state.user = null;
    render();
  }
}());
