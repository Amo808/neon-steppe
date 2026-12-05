#!/usr/bin/env node
// Раннер конвейера агентов. Спека: spec/pipeline.md, раздел «Раннер».
// node pipeline/run.mjs --once [--task <id>] [--base http://localhost:3000] [--model claude-opus-5-5]
//                       [--max-turns 40] [--agent-cmd "<команда>"]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const MODEL_TIMEOUT_MS = 15 * 60 * 1000;
const CHECKS_TIMEOUT_MS = 120 * 1000;
const DEV_TOOLS = 'Read,Edit,Write,Glob,Grep,Bash(node --test:*)';
const REVIEW_TOOLS = 'Read,Grep,Glob';
const REVIEW_MAX_TURNS = 15;

class InfraError extends Error {}

// ---------- аргументы ----------
export function parseArgs(argv) {
  const a = { once: false, task: null, base: 'http://localhost:3000', model: 'claude-opus-5-5', maxTurns: 40, agentCmd: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new InfraError(`нет значения для ${k}`);
      return argv[++i];
    };
    if (k === '--once') a.once = true;
    else if (k === '--task') a.task = v();
    else if (k === '--base') a.base = v().replace(/\/+$/, '');
    else if (k === '--model') a.model = v();
    else if (k === '--max-turns') a.maxTurns = Number(v());
    else if (k === '--agent-cmd') a.agentCmd = v();
    else throw new InfraError(`неизвестный аргумент: ${k}`);
  }
  if (!Number.isInteger(a.maxTurns) || a.maxTurns < 1) throw new InfraError('--max-turns должен быть целым > 0');
  return a;
}

function readToken() {
  if (process.env.AGENT_TOKEN) return process.env.AGENT_TOKEN.trim();
  for (const p of [join(ROOT, 'data', 'agent-token.txt'), join(process.cwd(), 'data', 'agent-token.txt')]) {
    if (existsSync(p)) return readFileSync(p, 'utf8').trim();
  }
  throw new InfraError('нет токена агента: задайте AGENT_TOKEN или data/agent-token.txt');
}

// ---------- API ----------
function makeApi(base, token) {
  return async (method, path, body) => {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new InfraError(`${method} ${path}: сервер недоступен (${e.cause?.code || e.message})`);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
    if (!res.ok) throw new InfraError(`${method} ${path}: ${res.status} ${text.slice(0, 500)}`);
    return json;
  };
}

// ---------- процессы ----------
const childEnv = (extra = {}) => {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT; // иначе вложенный node --test пишет служебный поток вместо вывода
  return env;
};

function quoteArg(s) {
  if (process.platform === 'win32') {
    if (!/[\s"()&|<>^%!,;=]/.test(s)) return s;
    return `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  }
  if (/^[\w@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try { child.kill('SIGKILL'); } catch {}
  }
}

// Запуск команды; stdin опционален. Не бросает при ненулевом коде, бросает при невозможности запуска.
function runProcess({ command, args = [], shell = false, cwd, env, input, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = shell
      ? spawn(command, { cwd, env, shell: true, windowsHide: true })
      : spawn(command, args, { cwd, env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(new InfraError(`не запустился процесс: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? null : code, timedOut, stdout, stderr, durationMs: Date.now() - started });
    });
    child.stdin.on('error', () => {});
    if (input !== undefined) child.stdin.end(input, 'utf8');
    else child.stdin.end();
  });
}

// ---------- разбор ответов ----------
export function lastJsonObject(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  try {
    const v = JSON.parse(t);
    if (Array.isArray(v)) {
      const objs = v.filter((x) => x && typeof x === 'object');
      return objs.reverse().find((x) => x.type === 'result') || objs[0] || null;
    }
    if (v && typeof v === 'object') return v;
  } catch {}
  const lines = t.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l.startsWith('{')) continue;
    try { const v = JSON.parse(l); if (v && typeof v === 'object') return v; } catch {}
  }
  const end = t.lastIndexOf('}');
  if (end < 0) return null;
  for (let i = t.indexOf('{'); i >= 0 && i < end; i = t.indexOf('{', i + 1)) {
    try { const v = JSON.parse(t.slice(i, end + 1)); if (v && typeof v === 'object') return v; } catch {}
  }
  return null;
}

export function parseVerdict(result) {
  const raw = String(result ?? '');
  const candidates = [];
  const fence = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  candidates.push(...fence.reverse(), raw);
  for (const c of candidates) {
    const obj = lastJsonObject(c);
    if (obj && (obj.verdict === 'pass' || obj.verdict === 'fail')) {
      return { verdict: obj.verdict, notes: typeof obj.notes === 'string' ? obj.notes : JSON.stringify(obj.notes ?? '') };
    }
  }
  return { verdict: 'fail', notes: `ревьюер вернул неразборчивый ответ\n\n${raw}` };
}

const tail = (s, n = 30) => String(s ?? '').replace(/\s+$/, '').split(/\r?\n/).slice(-n).join('\n');

// ---------- изменения относительно base.json ----------
function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}
function walk(dir, root = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, root, out);
    else if (st.isFile()) out[relative(root, p).split(sep).join('/')] = sha256File(p);
  }
  return out;
}
function changedFiles(workdir) {
  const basePath = join(dirname(workdir), 'base.json');
  if (!existsSync(basePath)) return null;
  const base = JSON.parse(readFileSync(basePath, 'utf8'));
  const now = walk(workdir);
  const out = [];
  for (const [p, h] of Object.entries(now)) {
    if (!(p in base)) out.push({ path: p, status: 'added' });
    else if (base[p] !== h) out.push({ path: p, status: 'modified' });
  }
  for (const p of Object.keys(base)) if (!(p in now)) out.push({ path: p, status: 'deleted' });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// ---------- лог и учёт ----------
function makeLog(runDir) {
  const logPath = join(runDir, 'log.md');
  const fence = (s) => {
    const body = String(s ?? '');
    let f = '~~~~';
    while (body.includes(f)) f += '~';
    return `${f}\n${body.replace(/\s+$/, '')}\n${f}`;
  };
  return {
    path: logPath,
    entry(title, text, block) {
      let md = `\n## ${new Date().toISOString()} ${title}\n\n`;
      if (text) md += `${text}\n\n`;
      if (block !== undefined) md += `${fence(block)}\n`;
      try { appendFileSync(logPath, md, 'utf8'); } catch (e) { console.error(`log.md: ${e.message}`); }
    },
  };
}

function ledger(runDir, row) {
  try {
    appendFileSync(join(runDir, '..', '..', 'ledger.jsonl'), JSON.stringify(row) + '\n', 'utf8');
  } catch (e) {
    console.error(`ledger.jsonl: ${e.message}`); // сбой учёта не роняет прогон
  }
}

// ---------- вызов модели ----------
async function callModel({ role, prompt, workdir, args, runDir, runId, taskId, log }) {
  const maxTurns = role === 'reviewer' ? Math.min(REVIEW_MAX_TURNS, args.maxTurns) : args.maxTurns;
  let command;
  if (args.agentCmd) {
    command = args.agentCmd;
  } else {
    const cli = ['claude', '-p', '--model', args.model, '--max-turns', String(maxTurns), '--output-format', 'json', '--setting-sources', 'project,local'];
    if (role === 'developer') cli.push('--permission-mode', 'acceptEdits', '--allowedTools', DEV_TOOLS);
    else cli.push('--allowedTools', REVIEW_TOOLS);
    command = cli.map(quoteArg).join(' ');
  }
  log.entry(`${role}: промпт`, `Команда: \`${command}\``, prompt);
  const r = await runProcess({
    command, shell: true, cwd: workdir, input: prompt, timeoutMs: MODEL_TIMEOUT_MS,
    env: childEnv({ PIPELINE_ROLE: role }),
  });
  const parsed = lastJsonObject(r.stdout);
  let result;
  if (parsed && 'result' in parsed) result = String(parsed.result ?? '');
  else if (parsed && parsed.subtype) result = `Вызов завершился без результата: ${parsed.subtype}`;
  else result = r.stdout;
  if (r.timedOut) result = `Вызов прерван по таймауту ${MODEL_TIMEOUT_MS / 60000} мин.\n\n${result}`;
  const call = {
    result,
    costUsd: Number(parsed?.total_cost_usd) || 0,
    turns: Number(parsed?.num_turns) || 0,
    sessionId: parsed?.session_id ?? null,
    durationMs: r.durationMs,
    code: r.code,
  };
  log.entry(
    `${role}: ответ`,
    `Код выхода: ${r.code ?? 'таймаут'}. Ходы: ${call.turns}. Стоимость: $${call.costUsd.toFixed(4)}. ` +
      `Длительность: ${(r.durationMs / 1000).toFixed(1)} с. Сессия: ${call.sessionId ?? '-'}.` +
      (r.stderr.trim() ? `\n\nstderr:\n\n~~~~\n${tail(r.stderr, 60)}\n~~~~` : ''),
    result,
  );
  ledger(runDir, {
    ts: new Date().toISOString(), runId, taskId, role, model: args.model,
    turns: call.turns, costUsd: call.costUsd, durationMs: call.durationMs, sessionId: call.sessionId,
  });
  return call;
}

async function runChecks(workdir, log) {
  const r = await runProcess({ command: process.execPath, args: ['--test'], cwd: workdir, env: childEnv(), timeoutMs: CHECKS_TIMEOUT_MS });
  let output = (r.stdout + (r.stderr ? `\n${r.stderr}` : '')).trim();
  if (r.timedOut) output += `\n\nПроверки прерваны по таймауту ${CHECKS_TIMEOUT_MS / 1000} с.`;
  const passed = r.code === 0;
  log.entry('Проверки: node --test', `Код выхода: ${r.code ?? 'таймаут'}. Итог: ${passed ? 'зелёные' : 'красные'}.`, output);
  return { passed, output, code: r.code };
}

// ---------- промпты ----------
function cardBlock(task, comments) {
  let s = `# Карточка\n\n## ${task.title}\n\n${task.description?.trim() || '(без описания)'}\n`;
  if (comments.length) {
    s += '\n## Комментарии\n';
    for (const c of comments) s += `\n### ${c.authorName ?? 'автор ' + c.authorId}, ${c.createdAt}\n${c.body}\n`;
  }
  return s;
}

function developerPrompt(task, comments, prev) {
  let p = `${readFileSync(join(HERE, 'prompts', 'developer.md'), 'utf8').trim()}\n\n${cardBlock(task, comments)}`;
  if (prev) {
    p += '\n# Замечания прошлой попытки\n\nПрошлая попытка в этой же папке не прошла. Твои прошлые правки на месте, продолжай с них.\n';
    p += `\n## Проверки (node --test): ${prev.checks.passed ? 'зелёные' : 'красные'}\n\n~~~~\n${tail(prev.checks.output, 60)}\n~~~~\n`;
    p += `\n## Независимая проверка: ${prev.review.verdict}\n\n${prev.review.notes}\n`;
  }
  return p;
}

function reviewerPrompt(task, comments, devReport, files, checks) {
  const list = files === null ? '(не удалось вычислить: нет base.json)'
    : files.length ? files.map((f) => `- ${f.path} (${f.status})`).join('\n') : '(изменений нет)';
  return `${readFileSync(join(HERE, 'prompts', 'reviewer.md'), 'utf8').trim()}\n\n${cardBlock(task, comments)}` +
    `\n# Отчёт разработчика\n\n${devReport}\n\n# Изменённые файлы\n\n${list}\n` +
    `\n# Хвост node --test (${checks.passed ? 'зелёные' : 'красные'})\n\n~~~~\n${tail(checks.output, 30)}\n~~~~\n`;
}

function buildSummary({ dev, review, checks, attempts, args, costUsd, devTurns, reviewTurns, ok }) {
  let s = '';
  if (!ok) {
    const what = [];
    if (!checks.passed) what.push('проверки `node --test` красные (хвост ниже)');
    if (review.verdict !== 'pass') what.push(`независимая проверка: fail. ${review.notes.split('\n')[0]}`);
    s += `## Не прошло после ${attempts} попыт${attempts === 1 ? 'ки' : 'ок'}\n\n` +
      what.map((w) => `- ${w}`).join('\n') +
      '\n\nНужно от человека: уточнить карточку по замечаниям ниже (или поправить вручную) и вернуть её в todo для нового прогона.\n\n';
  }
  s += `${dev.result.trim() || '(разработчик не дал отчёта)'}\n\n`;
  s += `## Независимая проверка\n\nВердикт: **${review.verdict}**\n\n${review.notes.trim()}\n\n`;
  s += `## Проверки\n\n\`node --test\`: ${checks.passed ? 'зелёные' : 'красные'}\n\n\`\`\`\n${tail(checks.output, 30)}\n\`\`\`\n\n`;
  s += `## Модель, ходы, стоимость, попыток\n\nМодель: ${args.agentCmd ? `${args.model} (через --agent-cmd)` : args.model}. ` +
    `Ходы: разработчик ${devTurns}, ревьюер ${reviewTurns}. Стоимость: $${costUsd.toFixed(4)}. Попыток разработчика: ${attempts}.\n`;
  return s;
}

// ---------- прогон ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const api = makeApi(args.base, readToken());

  let task;
  if (args.task) {
    task = (await api('GET', `/api/tasks/${encodeURIComponent(args.task)}`)).task;
  } else {
    const { tasks } = await api('GET', '/api/tasks');
    task = tasks.find((t) => t.status === 'todo' && t.agentTask && !t.archived);
  }
  if (!task) {
    console.log('нет задач');
    return 0;
  }

  const claim = await api('POST', `/api/tasks/${task.id}/claim`);
  const run = claim.run;
  task = claim.task || task;
  const workdir = run.workdir;
  const runDir = dirname(workdir);
  const log = makeLog(runDir);
  log.entry('Старт прогона', `Задача #${task.id} «${task.title}», run ${run.id}, workdir \`${workdir}\`, модель ${args.model}, max-turns ${args.maxTurns}.`);

  try {
    const { comments = [] } = await api('GET', `/api/tasks/${task.id}`);
    const ctx = { workdir, args, runDir, runId: run.id, taskId: task.id, log };
    let costUsd = 0, devTurns = 0, reviewTurns = 0, attempts = 0;
    let prev = null, dev, checks, review;

    for (attempts = 1; attempts <= 2; attempts++) {
      log.entry(`Попытка ${attempts}`);
      dev = await callModel({ ...ctx, role: 'developer', prompt: developerPrompt(task, comments, prev) });
      costUsd += dev.costUsd; devTurns += dev.turns;
      checks = await runChecks(workdir, log);
      const files = changedFiles(workdir);
      const rv = await callModel({ ...ctx, role: 'reviewer', prompt: reviewerPrompt(task, comments, dev.result, files, checks) });
      costUsd += rv.costUsd; reviewTurns += rv.turns;
      review = parseVerdict(rv.result);
      log.entry(`Вердикт ревьюера: ${review.verdict}`, null, review.notes);
      if (checks.passed && review.verdict === 'pass') break;
      prev = { checks, review };
      if (attempts === 2) break;
    }
    attempts = Math.min(attempts, 2);
    const ok = checks.passed && review.verdict === 'pass';
    const summary = buildSummary({ dev, review, checks, attempts, args, costUsd, devTurns, reviewTurns, ok });
    log.entry('Сдача (submit)', `checks.passed = ${ok}`, summary);

    const sub = await api('POST', `/api/runs/${run.id}/submit`, {
      summary,
      checks: { passed: ok, output: checks.output },
      model: args.model,
      costUsd: Math.round(costUsd * 1e6) / 1e6,
      turns: devTurns + reviewTurns,
    });
    log.entry('Итог', `Run: ${sub.run?.status}. Задача: ${sub.task?.status}. Стоимость: $${costUsd.toFixed(4)}.`);
    console.log(JSON.stringify({
      taskId: task.id, runId: run.id, status: sub.run?.status ?? null,
      checksPassed: checks.passed, verdict: review.verdict, costUsd: Math.round(costUsd * 1e6) / 1e6,
    }));
    return 0;
  } catch (e) {
    log.entry('Сбой раннера', null, e.stack || String(e));
    // не оставлять run висеть в running
    try {
      await api('POST', `/api/runs/${run.id}/submit`, {
        summary: `## Сбой раннера\n\n${e.message}\n\nНужно от человека: посмотреть log.md прогона и вернуть карточку в todo.`,
        checks: { passed: false, output: e.message },
        model: args.model,
      });
    } catch {}
    throw e;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`Ошибка раннера: ${e instanceof InfraError ? e.message : e.stack || e}`);
      process.exit(1);
    },
  );
}
