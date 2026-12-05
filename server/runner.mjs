// Управление конвейером из трекера и данные для страницы «Агенты»:
// POST /api/pipeline/run, POST /api/pipeline/stop, GET /api/pipeline/status, GET /api/runs, GET /api/runs/:id.
import { Router } from 'express';
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requireRole } from './auth.mjs';
import { now, tx } from './db.mjs';
import { conflict, notFound, parseId, validation } from './errors.mjs';
import { serializeRun } from './tasks.mjs';

/** Команда запуска по умолчанию: один прогон раннера против этого же сервера. */
export function defaultRunnerCommand({ root, port, taskId }) {
  const args = [join(root, 'pipeline', 'run.mjs'), '--once', '--base', `http://127.0.0.1:${port}`];
  if (taskId) args.push('--task', String(taskId));
  return { cmd: process.execPath, args };
}

/** Остановить процесс вместе с дочерними (раннер запускает claude и node --test). */
function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGTERM');
  } catch { /* процесс уже завершился */ }
}

/** Строки ledger.jsonl по runId: { [runId]: { developer, reviewer, calls: [...] } }. */
function readLedger(pipelineDir) {
  const out = {};
  const file = join(pipelineDir, 'ledger.jsonl');
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || !Number.isInteger(e.runId) || (e.role !== 'developer' && e.role !== 'reviewer')) continue;
    const slot = (out[e.runId] ??= { calls: [] });
    const acc = (slot[e.role] ??= { calls: 0, turns: 0, costUsd: 0, durationMs: 0 });
    acc.calls += 1;
    acc.turns += Number(e.turns) || 0;
    acc.costUsd += Number(e.costUsd) || 0;
    acc.durationMs += Number(e.durationMs) || 0;
    slot.calls.push({ at: e.ts ?? null, role: e.role, model: e.model ?? null, turns: Number(e.turns) || 0, costUsd: Number(e.costUsd) || 0, durationMs: Number(e.durationMs) || 0 });
  }
  return out;
}

const STEP_RE = /^## (\d{4}-\d{2}-\d{2}T[\d:.]+Z) (.+)$/;
const MAX_BODY = 60_000;

/** Разбор log.md раннера на шаги: [{ at, title, kind, role, meta, body }]. */
export function parseLog(text) {
  const steps = [];
  let cur = null;
  for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const m = STEP_RE.exec(line);
    if (m) { cur = { at: m[1], title: m[2].trim(), lines: [] }; steps.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return steps.map(({ at, title, lines }) => {
    let body = lines.join('\n').trim();
    const truncated = body.length > MAX_BODY;
    if (truncated) body = `${body.slice(0, MAX_BODY)}\n…`;
    const step = { at, title, kind: 'note', role: null, meta: {}, body, truncated };
    const num = (re) => { const x = re.exec(body); return x ? Number(x[1].replace(',', '.')) : null; };
    let m2;
    if (/^Старт прогона/.test(title)) step.kind = 'start';
    else if ((m2 = /^Попытка (\d+)/.exec(title))) { step.kind = 'attempt'; step.meta.attempt = Number(m2[1]); }
    else if ((m2 = /^(developer|reviewer): промпт/.exec(title))) { step.kind = 'prompt'; step.role = m2[1]; }
    else if ((m2 = /^(developer|reviewer): ответ/.exec(title))) {
      step.kind = 'answer'; step.role = m2[1];
      step.meta = { exitCode: num(/Код выхода: (-?\d+)/), turns: num(/Ходы: (\d+)/), costUsd: num(/Стоимость: \$(\d+(?:[.,]\d+)?)/), durationS: num(/Длительность: (\d+(?:[.,]\d+)?) с/) };
    } else if (/^Проверки/.test(title)) {
      step.kind = 'checks';
      step.meta = { passed: /Итог: зел/.test(body) ? true : /Итог: /.test(body) ? false : null, pass: num(/^# pass (\d+)/m), fail: num(/^# fail (\d+)/m), tests: num(/^# tests (\d+)/m) };
    } else if ((m2 = /^Вердикт ревьюера: (\w+)/.exec(title))) { step.kind = 'verdict'; step.meta.verdict = m2[1]; }
    else if (/^Сдача/.test(title)) { step.kind = 'submit'; step.meta.passed = /checks\.passed = true/.test(body); }
    else if (/^Итог/.test(title)) step.kind = 'result';
    else if (/ошибк|error|сбой/i.test(title)) step.kind = 'error';
    return step;
  });
}

export function runnerRouter(db, store, { root, pipelineDir, agentToken, runnerCommand = defaultRunnerCommand }) {
  const r = Router();
  const state = { running: false, startedAt: null, pid: null, taskId: null };

  const listRuns = db.prepare(`SELECT r.*, t.title AS task_title, t.archived AS task_archived, t.status AS task_status
                               FROM runs r LEFT JOIN tasks t ON t.id = r.task_id ORDER BY r.id DESC`);
  const oneRun = db.prepare(`SELECT r.*, t.title AS task_title, t.archived AS task_archived, t.status AS task_status
                             FROM runs r LEFT JOIN tasks t ON t.id = r.task_id WHERE r.id = ?`);

  // В ленте не нужны путь копии и длинные тексты: они есть в GET /api/runs/:id и GET /api/tasks/:id.
  const brief = (row, ledger) => {
    const { workdir, summary, checksOutput, ...run } = serializeRun(row);
    return {
      ...run,
      taskTitle: row.task_title ?? null,
      taskArchived: !!row.task_archived,
      taskStatus: row.task_status ?? null,
      developer: ledger[row.id]?.developer ?? null,
      reviewer: ledger[row.id]?.reviewer ?? null,
    };
  };

  r.get('/pipeline/status', (req, res) => {
    res.json({ running: state.running, startedAt: state.startedAt });
  });

  r.post('/pipeline/run', requireRole('admin'), (req, res) => {
    if (state.running) return conflict(res, 'already_running');
    const taskId = req.body?.taskId;
    if (taskId !== undefined && taskId !== null) {
      if (!Number.isInteger(taskId) || !store.get(taskId)) return validation(res, { taskId: 'unknown_task' });
    }
    const port = req.socket.localPort;
    const { cmd, args } = runnerCommand({ root, port, taskId: taskId ?? null });
    let out = 'ignore';
    try {
      mkdirSync(pipelineDir, { recursive: true });
      out = openSync(join(pipelineDir, 'runner-from-tracker.log'), 'a');
    } catch { out = 'ignore'; }
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: root,
        detached: true,
        stdio: ['ignore', out, out],
        env: { ...process.env, AGENT_TOKEN: agentToken },
        windowsHide: true,
      });
    } catch (e) {
      if (typeof out === 'number') closeSync(out);
      return res.status(500).json({ error: 'internal', message: e.message });
    }
    if (typeof out === 'number') closeSync(out);
    Object.assign(state, { running: true, startedAt: new Date().toISOString(), pid: child.pid, taskId: taskId ?? null });
    const done = () => Object.assign(state, { running: false, pid: null, taskId: null });
    child.once('exit', done);
    child.once('error', done);
    child.unref();
    res.status(202).json({ started: true });
  });

  // Остановить раннер, запущенный из трекера. Прогон в статусе running закрывается как failed,
  // карточка возвращается в «К работе» с комментарием. Живая игра не трогается.
  r.post('/pipeline/stop', requireRole('admin'), (req, res) => {
    if (!state.running) return conflict(res, 'not_running');
    killTree(state.pid);
    const running = db.prepare("SELECT * FROM runs WHERE status = 'running'").all();
    tx(db, () => {
      for (const run of running) {
        db.prepare("UPDATE runs SET status = 'failed', summary = COALESCE(summary, ?), finished_at = ? WHERE id = ?")
          .run('Прогон остановлен админом.', now(), run.id);
        const t = store.get(run.task_id);
        if (t && !t.archived && t.status === 'in_progress') store.moveTask(t.id, 'todo');
        if (t) store.addComment(t.id, req.user.id, `Прогон ${run.id} остановлен админом.`);
      }
    });
    Object.assign(state, { running: false, pid: null, taskId: null });
    res.json({ stopped: true, runs: running.map((x) => x.id) });
  });

  // Настройки конвейера для админа: лимиты раннера (значения по умолчанию из pipeline/run.mjs),
  // где лежит токен агента (сам токен не отдаётся) и расход по ролям из ledger.jsonl.
  r.get('/pipeline/config', requireRole('admin'), (req, res) => {
    const ledger = readLedger(pipelineDir);
    const byRole = { developer: { calls: 0, turns: 0, costUsd: 0, durationMs: 0 }, reviewer: { calls: 0, turns: 0, costUsd: 0, durationMs: 0 } };
    for (const slot of Object.values(ledger)) {
      for (const role of ['developer', 'reviewer']) {
        if (!slot[role]) continue;
        for (const k of Object.keys(byRole[role])) byRole[role][k] += slot[role][k];
      }
    }
    const agent = db.prepare("SELECT u.id, u.name, u.active, (SELECT COUNT(*) FROM api_tokens t WHERE t.user_id = u.id) AS tokens FROM users u WHERE u.role = 'agent' ORDER BY u.id LIMIT 1").get();
    res.json({
      limits: { model: 'claude-opus-5-5', maxTurns: 40, maxAttempts: 2, checksTimeoutS: 120, parallelRuns: 1 },
      agent: agent ? { id: agent.id, name: agent.name, active: !!agent.active, tokenSet: agent.tokens > 0, tokenFile: 'data/agent-token.txt', tokenStorage: 'sha256' } : null,
      cost: { ...byRole, totalUsd: byRole.developer.costUsd + byRole.reviewer.costUsd, runs: Object.keys(ledger).length },
      runner: { running: state.running, startedAt: state.startedAt },
    });
  });

  r.get('/runs', (req, res) => {
    const ledger = readLedger(pipelineDir);
    res.json({ runs: listRuns.all().map((row) => brief(row, ledger)) });
  });

  r.get('/runs/:id', (req, res) => {
    const id = parseId(req.params.id);
    const row = id && oneRun.get(id);
    if (!row) return notFound(res);
    const ledger = readLedger(pipelineDir);
    const { workdir, ...full } = serializeRun(row);
    const siblings = db.prepare('SELECT id, status FROM runs WHERE task_id = ? ORDER BY id').all(row.task_id);
    const idx = siblings.findIndex((s) => s.id === row.id);
    const logFile = join(pipelineDir, 'runs', String(row.id), 'log.md');
    res.json({
      run: {
        ...brief(row, ledger),
        summary: full.summary,
        checksOutput: full.checksOutput,
        calls: ledger[row.id]?.calls ?? [],
      },
      attempt: idx + 1,
      taskRuns: siblings,
      prevRunId: idx > 0 ? siblings[idx - 1].id : null,
      nextRunId: idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1].id : null,
      steps: existsSync(logFile) ? parseLog(readFileSync(logFile, 'utf8')) : [],
    });
  });

  return r;
}
