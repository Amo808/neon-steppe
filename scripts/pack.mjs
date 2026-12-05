#!/usr/bin/env node
// Упаковка: собирает submission/ и dreams-test.zip в корне проекта.
// Использование: node scripts/pack.mjs (PROMPTS.md сначала обнови: node scripts/export-prompts.mjs)
// Только встроенные модули Node; zip делает PowerShell Compress-Archive (Windows) или zip/tar.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { ROOT, selectSessions, buildMarkdown, redact } from './export-prompts.mjs';

const OUT = path.join(ROOT, 'submission');
const ZIP = path.join(ROOT, 'dreams-test.zip');

// Что не берём (пути относительно корня, через '/')
const EXCLUDE = [
  /^node_modules(\/|$)/,
  /(^|\/)node_modules(\/|$)/,
  /^data(\/|$)/,
  /^scripts\/redact\.local\.json$/,
  /^submission(\/|$)/,
  /^sessions(\/|$)/,
  /\.zip$/i,
  /^\.pipeline\/runs\/[^/]+\/game(\/|$)/,
  /^\.pipeline\/backups(\/|$)/,
  /^\.git(\/|$)/,
  /^\.claude\/settings\.local\.json$/,
  /(^|\/)\.env(\..*)?$/,
];
const excluded = (rel) => EXCLUDE.some((re) => re.test(rel));

function copyTree(srcDir, dstDir, relBase = '') {
  for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${e.name}` : e.name;
    if (excluded(rel)) continue;
    const src = path.join(srcDir, e.name);
    const dst = path.join(dstDir, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      copyTree(src, dst, rel);
    } else if (e.isFile() && /^\.pipeline\/.*\.(md|jsonl|json|txt)$/.test(rel)) {
      // логи прогонов конвейера проходят ту же чистку, что и экспорт сессий
      fs.writeFileSync(dst, redact(fs.readFileSync(src, 'utf8'), { plain: true }), 'utf8');
    } else if (e.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

// Записи журнала с контекстом окружения, а не с работой: сырые запросы к API (там весь системный промпт),
// списки скиллов, плагинов и MCP, инструкции и память других проектов автора. Содержимое заменяется пометкой,
// тип записи, время и связи (uuid) остаются.
const CUT_RECORDS = new Set(['api-request-blob', 'api-request', 'api-request-shape']);
const CUT_ATTACHMENTS = new Set([
  'environment', 'skill_listing', 'instructions', 'session_context', 'credential_org', 'deferred_tools_delta',
  'deferred_tools_record', 'agent_listing_delta', 'mcp_instructions_delta', 'prompt_snapshot', 'remote_session_change',
  'critical_system_reminder', 'hook_additional_context', 'hook_non_blocking_error',
]);
const NOTE = '[удалено: контекст окружения (системный промпт, списки скиллов и MCP, память и инструкции других проектов автора)]';
function cleanLine(line) {
  if (!line.trim()) return line;
  let r;
  try { r = JSON.parse(line); } catch { return line; }
  const keep = (o) => ({ type: o.type, timestamp: o.timestamp, uuid: o.uuid, parentUuid: o.parentUuid, sessionId: o.sessionId });
  if (CUT_RECORDS.has(r.type)) return JSON.stringify({ ...keep(r), removed: NOTE });
  if (r.type === 'attachment' && r.attachment) {
    const t = r.attachment.type;
    const sensitiveMemory = t === 'nested_memory' && !/dreams-test/.test(JSON.stringify(r.attachment).slice(0, 400));
    if (CUT_ATTACHMENTS.has(t) || sensitiveMemory) return JSON.stringify({ ...keep(r), attachment: { type: t, removed: NOTE } });
  }
  return line;
}

function dirSize(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.size;
  return fs.readdirSync(p).reduce((s, n) => s + dirSize(path.join(p, n)), 0);
}
const human = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(2)} МБ` : `${(b / 1024).toFixed(1)} КБ`);

function makeZip(srcDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
  const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  if (process.platform === 'win32' && fs.existsSync(winTar)) {
    // bsdtar из Windows пишет zip с путями через '/', такой архив читается везде
    // (Compress-Archive в PowerShell 5.1 пишет '\', это запасной путь)
    execFileSync(winTar, ['-a', '-cf', zipPath, ...fs.readdirSync(srcDir)], { cwd: srcDir, stdio: 'inherit' });
  } else if (process.platform === 'win32') {
    const q = (s) => `'${s.replace(/'/g, "''")}'`;
    // Compress-Archive не берёт скрытые файлы через '*', поэтому передаём список явно
    const cmd = `$ErrorActionPreference='Stop'; $items = Get-ChildItem -Force -LiteralPath ${q(srcDir)} | ForEach-Object { $_.FullName }; Compress-Archive -LiteralPath $items -DestinationPath ${q(zipPath)} -CompressionLevel Optimal`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { stdio: 'inherit' });
  } else {
    try {
      execFileSync('zip', ['-qr', zipPath, '.'], { cwd: srcDir, stdio: 'inherit' });
    } catch {
      execFileSync('tar', ['-a', '-cf', zipPath, '.'], { cwd: srcDir, stdio: 'inherit' });
    }
  }
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // 1. Исходники проекта
  copyTree(ROOT, OUT);

  // 2. Сессии: те же, что попали в PROMPTS.md, с чисткой e-mail и секретов
  const sessions = selectSessions();
  const sessDir = path.join(OUT, 'sessions');
  fs.mkdirSync(sessDir, { recursive: true });
  const rows = [];
  for (const s of sessions) {
    const raw = fs.readFileSync(s.file, 'utf8');
    const clean = redact(raw.split('\n').map(cleanLine).join('\n'));
    const parts = s.file.split(/[\\/]/);
    const pi = parts.lastIndexOf('projects');
    const rel = parts.slice(pi + 1).join('/').split(`Users-${os.userInfo().username}-`).join('Users-[удалено-имя]-');
    const dst = path.join(sessDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, clean, 'utf8');
    const n = (raw.match(/\n/g) || []).length;
    const red = (clean.match(/\[удалено: [^\]]+\]/g) || []).length;
    rows.push(`| \`${rel}\` | ${s.kind} | ${n} | ${red} |`);
    // meta-файлы субагентов (тип, описание, модель) кладём рядом
    const meta = s.file.replace(/\.jsonl$/, '.meta.json');
    if (fs.existsSync(meta)) fs.writeFileSync(dst.replace(/\.jsonl$/, '.meta.json'), redact(fs.readFileSync(meta, 'utf8')), 'utf8');
  }
  // Если PROMPTS.md ещё нет, собираем его из тех же сессий
  if (!fs.existsSync(path.join(OUT, 'PROMPTS.md'))) fs.writeFileSync(path.join(OUT, 'PROMPTS.md'), buildMarkdown(sessions).md, 'utf8');

  fs.writeFileSync(path.join(sessDir, 'README.md'), [
    '# Экспорт сессий Claude Code',
    '',
    'Копии JSONL-журналов сессий, в которых делалось тестовое: главная сессия, её субагенты и агенты workflow, сессии агентов конвейера (`claude -p`).',
    'Формат: одна JSON-запись на строку (`type`: user, assistant, system и служебные), `timestamp` в UTC, `sessionId`, у ответов `message.model`.',
    'Пути повторяют `~/.claude/projects/<проект>/...`. Субагенты лежат в `<sessionId>/subagents/`, рядом `.meta.json` с типом, описанием и моделью.',
    '',
    'Чистка: e-mail заменены на `[удалено: e-mail]`; строки вида `sk-...`, `Bearer <токен>` и hex-строки от 40 символов заменены на `[удалено: секрет]`. Под последнее правило попадают и безобидные хэши.',
    'Ещё убраны: имена автора и третьих лиц, город, телефон, работодатель (`[удалено: имя]` и т. п.), названия других проектов автора под NDA (`[удалено: NDA]`, `[удалено: другой проект]`), служебные блоки окружения с памятью и почтой автора. У записей с сырыми запросами к API (`api-request*`) и у вложений со списками скиллов, MCP, инструкциями и памятью других проектов содержимое заменено пометкой, тип записи, время и uuid сохранены. В путях имя пользователя Windows заменено на `[удалено-имя]`.',
    'Сессии, не относящиеся к тестовому (другие проекты, сессия-куратор), не включены. Читаемая выжимка запросов: `PROMPTS.md` в корне.',
    '',
    '| Файл | Вид | Строк | Замен |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n'), 'utf8');

  // 3. Архив
  makeZip(OUT, ZIP);

  console.log('submission/:');
  for (const n of fs.readdirSync(OUT).sort()) {
    const p = path.join(OUT, n);
    const isDir = fs.statSync(p).isDirectory();
    console.log(`  ${n}${isDir ? '/' : ''}  ${human(dirSize(p))}`);
  }
  console.log(`Сессий: ${sessions.length}`);
  console.log(`Архив: ${path.relative(ROOT, ZIP)}  ${human(fs.statSync(ZIP).size)}`);
}

main();
