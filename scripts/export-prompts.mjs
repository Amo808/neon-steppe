#!/usr/bin/env node
// Журнал запросов: читает JSONL сессий Claude Code и пишет PROMPTS.md в корень проекта.
// Использование: node scripts/export-prompts.mjs [файл.jsonl | папка ...]
// Без аргументов берёт сессии по умолчанию (см. DEFAULT_*). Только встроенные модули Node.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
// папка проектов Claude Code для рабочей папки ~/andrew (имя пользователя берётся из системы)
const DEFAULT_DIR = path.join(PROJECTS, path.join(os.homedir(), 'andrew').replace(/[:\\/]/g, '-'));
export const MAIN_SESSION = '629a93ff-f802-404d-ac2d-72aeaf628875';
const CUTOFF = Date.parse('2026-12-04T19:00:00Z');
const TOOL = 'Claude Code (десктоп)';

// ---------- чистка секретов ----------
const REDACTIONS = [
  // не начинать сразу после '\' (иначе ломается JSON-экранирование вида \n@AGENTS.md)
  // и не трогать ссылки на файлы вида x@AGENTS.md
  [/(?<![\\\w.%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?!(?:md|mjs|cjs|js|json|ts|py|txt|html|css|jsonl)\b)[A-Za-z]{2,}\b/g, '[удалено: e-mail]'],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[удалено: секрет]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g, 'Bearer [удалено: секрет]'],
  [/\b[0-9a-fA-F]{40,}\b/g, '[удалено: секрет]'],
];
// Служебные блоки окружения (память автора, его почта, другие проекты) вырезаются целиком.
// Первый шаблон не выходит за пределы JSON-строки (не пересекает неэкранированную кавычку),
// второй для обычного текста (PROMPTS.md).
// Сам список имён и проектов лежит в scripts/redact.local.json: он не входит ни в архив, ни в git,
// иначе список вычищенного был бы утечкой. Без файла работает только общая чистка выше.
const LOCAL_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'redact.local.json');
const LOCAL = fs.existsSync(LOCAL_FILE) ? JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8')) : {};
const USER = os.userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EXCLUDED_TITLES = LOCAL.excludedTitles || [];
const SENSITIVE = new RegExp(`MEMORY\\.md|userEmail${LOCAL.sensitive ? `|${LOCAL.sensitive}` : ''}`, 'i');
const BLOCK_JSON = /<system-reminder>(?:[^"\\]|\\.)*?<\/system-reminder>/g;
const BLOCK_TEXT = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const BLOCK_NOTE = '<system-reminder>[удалено: служебный контекст окружения: память, почта и другие проекты автора]</system-reminder>';
// начало слова и для кириллицы; \n, \r, \t из JSON-экранирования считаются границей
const L = '(?<=^|[^A-Za-zА-Яа-яЁё0-9]|\\\\[nrt])';
const LABELS = { nda: 'NDA', names: 'имя', employer: 'работодатель', city: 'город', other: 'другой проект' };
const WORDS = [
  [new RegExp(`(Users(?:\\\\\\\\|\\\\|/|-))${USER}(?![A-Za-z])`, 'g'), '$1[удалено: имя]'],
  [/(?<!\d)\+?7\d{10}(?!\d)/g, '[удалено: телефон]'],
  ...Object.entries(LABELS).flatMap(([k, label]) => (LOCAL[k] || []).map((src) => [new RegExp(`${L}(?<!(?<!\\\\)(?:\\\\\\\\)*\\\\)${src}`, 'gi'), `[удалено: ${label}]`])),
];
export function redact(text, { plain = false } = {}) {
  let s = text;
  const cut = (m) => (SENSITIVE.test(m) ? BLOCK_NOTE : m);
  s = s.replace(BLOCK_JSON, cut);
  if (plain) s = s.replace(BLOCK_TEXT, cut);
  for (const [re, rep] of REDACTIONS) s = s.replace(re, rep);
  for (const [re, rep] of WORDS) s = s.replace(re, rep);
  return s;
}

// ---------- выбор файлов ----------
function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

function readRecords(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* битая строка, пропуск */ }
  }
  return out;
}

const isSubagentFile = (f) => /[\\/]subagents[\\/]/.test(f);
const isPipelineDir = (f) => /dreams-test-+pipeline-runs/i.test(f);
// id родительской сессии для файлов из <sessionId>/subagents/**
function parentSessionId(f) {
  const m = f.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[\\/]subagents[\\/]/);
  return m ? m[1] : null;
}

// Текст запроса пользователя (без tool_result); null, если это не человеческий запрос.
function userText(rec) {
  const c = rec?.message?.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return null;
  if (c.length && c.every((x) => x.type === 'tool_result')) return null;
  const parts = [];
  for (const x of c) {
    if (x.type === 'text') parts.push(x.text);
    else if (x.type === 'image') parts.push('[изображение]');
  }
  return parts.length ? parts.join('\n') : null;
}

function sessionQualifies(records, file) {
  const title = records.find((r) => r.type === 'custom-title')?.customTitle;
  if (title && EXCLUDED_TITLES.includes(title)) return false;
  if (records.some((r) => typeof r.cwd === 'string' && /dreams-test/i.test(r.cwd))) return true;
  if (/dreams-test/i.test(file)) return true;
  // упоминание в самих запросах пользователя, а не в выводе инструментов
  return records.some((r) => {
    if (r.type !== 'user') return false;
    const t = userText(r);
    return t && /Dreams|dreams-test/.test(t);
  });
}

/**
 * Возвращает отобранные сессии: [{ file, kind: 'main'|'subagent'|'pipeline', records }]
 */
export function selectSessions(args = []) {
  let candidates = [];
  if (args.length) {
    for (const a of args) {
      const st = fs.statSync(a);
      candidates.push(...(st.isDirectory() ? walk(a) : [a]));
    }
  } else {
    candidates.push(...walk(DEFAULT_DIR));
    let dirs = [];
    try { dirs = fs.readdirSync(PROJECTS).filter((d) => /dreams-test/i.test(d)); } catch {}
    for (const d of dirs) candidates.push(...walk(path.join(PROJECTS, d)));
    candidates = candidates.filter((f) => fs.statSync(f).mtimeMs > CUTOFF);
  }
  candidates = [...new Set(candidates.map((f) => path.resolve(f)))]
    .filter((f) => !/[\\/]journal\.jsonl$/.test(f));

  const tops = candidates.filter((f) => !isSubagentFile(f));
  const chosen = new Map();
  for (const f of tops) {
    const records = readRecords(f);
    const isMain = path.basename(f, '.jsonl') === MAIN_SESSION;
    if (isMain || sessionQualifies(records, f)) {
      chosen.set(f, { file: f, kind: isPipelineDir(f) ? 'pipeline' : 'main', records });
    }
  }
  const chosenIds = new Set([...chosen.keys()].map((f) => path.basename(f, '.jsonl')));
  for (const f of candidates.filter(isSubagentFile)) {
    const pid = parentSessionId(f);
    if (pid && (pid === MAIN_SESSION || chosenIds.has(pid))) {
      chosen.set(f, { file: f, kind: isPipelineDir(f) ? 'pipeline' : 'subagent', records: readRecords(f) });
    }
  }
  return [...chosen.values()];
}

// ---------- форматирование ----------
function fmtTime(ts) {
  const d = new Date(Date.parse(ts) + 7 * 3600 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}
function fence(text) {
  const t = redact(text, { plain: true });
  const ticks = (t.match(/`{3,}/g) || []).reduce((m, s) => Math.max(m, s.length + 1), 3);
  const f = '`'.repeat(ticks);
  return `${f}text\n${t}\n${f}`;
}
function nextModel(records, idx) {
  for (let i = idx + 1; i < records.length; i++) {
    const r = records[i];
    if (r.type === 'assistant' && r.message?.model && r.message.model !== '<synthetic>') return r.message.model;
  }
  return 'не определена';
}

function collectUserPrompts(sessions) {
  const items = [];
  for (const s of sessions.filter((x) => x.kind === 'main')) {
    s.records.forEach((r, i) => {
      // Сообщения, отправленные, пока модель работала: в JSONL это вложение queued_command,
      // отдельной записи type=user у них нет (поглощены посреди хода).
      if (r.type === 'attachment' && r.attachment?.type === 'queued_command' && !r.isSidechain) {
        const a = r.attachment;
        const kind = a.origin?.kind;
        const ts = a.timestamp || r.timestamp;
        if (!ts || Date.parse(ts) < CUTOFF || typeof a.prompt !== 'string') return;
        const sid = r.sessionId || path.basename(s.file, '.jsonl');
        const base = { ts, model: nextModel(s.records, i), sid, queued: true };
        if (kind === 'human') items.push({ ...base, kind: 'user', text: a.prompt });
        else if (kind === 'peer') items.push({ ...base, kind: 'cross', text: a.prompt });
        return;
      }
      if (r.type !== 'user' || r.isSidechain) return;
      if (!r.timestamp || Date.parse(r.timestamp) < CUTOFF) return;
      const t = userText(r);
      if (t == null) return;
      const trimmed = t.trimStart();
      const sid = r.sessionId || path.basename(s.file, '.jsonl');
      const base = { ts: r.timestamp, model: nextModel(s.records, i), sid };
      if (t.includes('<cross-session-message')) { items.push({ ...base, kind: 'cross', text: t }); return; }
      if (r.isMeta) return;
      if (trimmed.startsWith('<command-name>') || trimmed.startsWith('<command-message>')) {
        const name = (t.match(/<command-name>([^<]*)<\/command-name>/) || [])[1] || '';
        const args = (t.match(/<command-args>([^<]*)<\/command-args>/) || [])[1] || '';
        if (name.startsWith('/')) items.push({ ...base, kind: 'command', text: `${name} ${args}`.trim() });
        return;
      }
      if (/^<(local-command-|system-reminder>|task-notification>)/.test(trimmed)) return;
      items.push({ ...base, kind: 'user', text: t });
    });
  }
  items.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  // одно и то же сообщение могло попасть и вложением, и записью user
  const seen = new Set();
  return items.filter((it) => {
    const key = `${it.kind}|${it.text.trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function firstPrompt(s) {
  const recs = s.records;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type !== 'user' || r.isMeta) continue;
    const t = userText(r);
    if (t == null) continue;
    return { ts: r.timestamp, text: t, model: nextModel(recs, i), idx: i };
  }
  return null;
}

function subagentInfo(s) {
  const fp = firstPrompt(s);
  if (!fp) return null;
  const agentId = s.records.find((r) => r.agentId)?.agentId || path.basename(s.file, '.jsonl');
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(s.file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch {}
  const wf = (s.file.match(/[\\/]workflows[\\/]([^\\/]+)[\\/]/) || [])[1];
  return { ...fp, agentId, sid: parentSessionId(s.file), meta, wf };
}

export function buildMarkdown(sessions) {
  const L = [];
  L.push('# Журнал запросов (PROMPTS)');
  L.push('');
  L.push(`Собрано скриптом \`scripts/export-prompts.mjs\` из JSONL сессий Claude Code. Время UTC+7. Инструмент: ${TOOL}.`);
  L.push('Из текста вычищены e-mail и похожие на секреты строки (`sk-...`, `Bearer ...`, hex-токены от 40 символов), на их месте `[удалено: ...]`.');
  L.push('Служебные записи (результаты инструментов, `<system-reminder>`, `<task-notification>`, вывод локальных команд, раскрытие скиллов) пропущены.');
  L.push('Также вычищены имена, город, работодатель и названия других проектов автора под NDA, на их месте тоже `[удалено: ...]`.');
  L.push('');
  L.push('> От автора: запросы дословные, как требует ТЗ. Писал быстро и по-рабочему, с опечатками, многое отправлял, пока агенты ещё работали. Ход мысли и принятые решения с причинами в `WORKLOG.md` (раздел DECISIONS) и в README, раздел «Как я работал с агентами».');
  L.push('');
  L.push('## Запросы пользователя');
  L.push('');
  const items = collectUserPrompts(sessions);
  let n = 0;
  for (const it of items) {
    if (it.kind === 'command') {
      L.push(`- ${fmtTime(it.ts)} · команда: ${redact(it.text, { plain: true })} · сессия \`${it.sid}\``);
      L.push('');
      continue;
    }
    n++;
    const head = it.kind === 'cross'
      ? `### ${n}. ${fmtTime(it.ts)} · сообщение от сессии-куратора (не пользователь)`
      : `### ${n}. ${fmtTime(it.ts)}`;
    L.push(it.queued ? `${head} · отправлено, пока модель работала` : head);
    L.push('');
    L.push(`Инструмент: ${TOOL} · модель: \`${it.model}\` · сессия: \`${it.sid}\``);
    L.push('');
    L.push(fence(it.text));
    L.push('');
  }

  L.push('## Запросы субагентам');
  L.push('');
  const subs = sessions.filter((s) => s.kind === 'subagent').map(subagentInfo).filter(Boolean)
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  subs.forEach((a, i) => {
    const desc = a.meta.description ? ` · ${a.meta.description}` : '';
    const type = a.meta.agentType ? ` · тип: ${a.meta.agentType}` : '';
    const wf = a.wf ? ` · workflow: ${a.wf}` : '';
    L.push(`### С${i + 1}. ${fmtTime(a.ts)}${desc}`);
    L.push('');
    L.push(`Модель: \`${a.model}\`${type}${wf} · агент: \`${a.agentId}\` · родительская сессия: \`${a.sid}\``);
    L.push('');
    L.push(fence(a.text));
    L.push('');
  });

  L.push('## Запросы агентам конвейера');
  L.push('');
  L.push('Промпты агентов конвейера лежат дословно в логах прогонов:');
  L.push('');
  const runsDir = path.join(ROOT, '.pipeline', 'runs');
  let runs = [];
  try { runs = fs.readdirSync(runsDir).filter((d) => fs.existsSync(path.join(runsDir, d, 'log.md'))).sort(); } catch {}
  if (!runs.length) L.push('- (прогонов пока нет)');
  for (const r of runs) L.push(`- [.pipeline/runs/${r}/log.md](.pipeline/runs/${r}/log.md)`);
  const pipe = sessions.filter((s) => s.kind === 'pipeline').map((s) => ({ s, fp: firstPrompt(s) })).filter((x) => x.fp);
  if (pipe.length) {
    L.push('');
    L.push('Сессии агентов конвейера (`claude -p`), копии в `sessions/`:');
    L.push('');
    for (const { s, fp } of pipe.sort((a, b) => Date.parse(a.fp.ts) - Date.parse(b.fp.ts))) {
      L.push(`- ${fmtTime(fp.ts)} · модель \`${fp.model}\` · \`${path.basename(s.file)}\``);
    }
  }
  L.push('');
  return { md: L.join('\n'), stats: { prompts: n, commands: items.filter((x) => x.kind === 'command').length, cross: items.filter((x) => x.kind === 'cross').length, subagents: subs.length, runs: runs.length, pipelineSessions: pipe.length } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const sessions = selectSessions(process.argv.slice(2));
  const { md, stats } = buildMarkdown(sessions);
  const out = path.join(ROOT, 'PROMPTS.md');
  fs.writeFileSync(out, md, 'utf8');
  console.log(`PROMPTS.md: файлов сессий ${sessions.length}, запросов ${stats.prompts} (из них от куратора ${stats.cross}), команд ${stats.commands}, субагентов ${stats.subagents}, прогонов конвейера ${stats.runs}`);
}
