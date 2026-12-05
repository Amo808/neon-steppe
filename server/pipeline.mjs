// Конвейер: claim, submit, approve, reject, diff (spec/pipeline.md, раздел «Сервер»).
import { Router } from 'express';
import { cpSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { requireRole, sha256 } from './auth.mjs';
import { now, tx } from './db.mjs';
import { conflict, isNonEmpty, notFound, parseId, validation } from './errors.mjs';
import { serializeRun } from './tasks.mjs';

const SKIP_DIRS = new Set(['node_modules']);
const PROTECTED_PREFIX = 'tests/contract/';

const toRel = (root, abs) => relative(root, abs).split(sep).join('/');
const absOf = (root, rel) => join(root, ...rel.split('/'));

/** { "<относительный путь с />": "<sha256>" } для всех файлов папки (без node_modules). */
export function hashTree(root) {
  const out = {};
  if (!existsSync(root)) return out;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(p);
      } else if (e.isFile()) {
        out[toRel(root, p)] = sha256(readFileSync(p));
      }
    }
  };
  walk(root);
  return out;
}

const hashFile = (path) => (existsSync(path) ? sha256(readFileSync(path)) : null);

/** Изменения workdir относительно base: [{ path, status, hash }] по алфавиту. */
function computeChanges(workdir, base) {
  const cur = hashTree(workdir);
  const changes = [];
  for (const [p, h] of Object.entries(cur)) {
    if (!(p in base)) changes.push({ path: p, status: 'added', hash: h });
    else if (base[p] !== h) changes.push({ path: p, status: 'modified', hash: h });
  }
  for (const p of Object.keys(base)) if (!(p in cur)) changes.push({ path: p, status: 'deleted', hash: null });
  return changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

const readJson = (path, fallback) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
};

const tail = (text, n) => String(text ?? '').split(/\r?\n/).slice(-n).join('\n');

const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);

export function pipelineRouter(db, store, { gameDir, pipelineDir }) {
  const r = Router();
  const runDir = (runId) => join(pipelineDir, 'runs', String(runId));
  const getRun = db.prepare('SELECT * FROM runs WHERE id = ?');
  const reviewRun = db.prepare("SELECT * FROM runs WHERE task_id = ? AND status = 'awaiting_review' ORDER BY id DESC LIMIT 1");
  const agentUser = () => db.prepare("SELECT id FROM users WHERE role = 'agent' ORDER BY id LIMIT 1").get();

  const loadTask = (req, res) => {
    const id = parseId(req.params.id);
    const t = id && store.get(id);
    if (!t) { notFound(res); return null; }
    return t;
  };
  const reply = (res, taskId, runId) => res.json({ task: store.serializeById(taskId), run: serializeRun(getRun.get(runId)) });

  // claim: только агент; задача todo + agentTask + не в архиве.
  r.post('/tasks/:id/claim', requireRole('agent'), (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    if (!(t.status === 'todo' && t.agent_task && !t.archived)) return conflict(res, 'not_claimable');

    const runId = Number(db.prepare("INSERT INTO runs(task_id, status, started_at) VALUES (?, 'running', ?)")
      .run(t.id, now()).lastInsertRowid);
    const dir = runDir(runId);
    const workdir = join(dir, 'game');
    try {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      cpSync(gameDir, workdir, {
        recursive: true,
        filter: (src) => !src.split(/[\\/]/).some((part) => SKIP_DIRS.has(part)),
      });
      writeFileSync(join(dir, 'base.json'), JSON.stringify(hashTree(workdir), null, 2));
    } catch (e) {
      db.prepare("UPDATE runs SET status = 'failed', summary = ?, finished_at = ? WHERE id = ?")
        .run(`Не удалось создать копию игры: ${e.message}`, now(), runId);
      return res.status(500).json({ error: 'internal', message: e.message });
    }
    tx(db, () => {
      db.prepare('UPDATE runs SET workdir = ? WHERE id = ?').run(workdir, runId);
      store.moveTask(t.id, 'in_progress', undefined, { assignee_id: (agentUser() || req.user).id });
    });
    reply(res, t.id, runId);
  });

  // submit: сервер сам считает изменения.
  r.post('/runs/:id/submit', requireRole('agent'), (req, res) => {
    const id = parseId(req.params.id);
    const run = id && getRun.get(id);
    if (!run) return notFound(res);
    if (run.status !== 'running') return conflict(res, 'not_running');
    const { summary, checks, model, costUsd, turns } = req.body || {};
    const details = {};
    if (summary !== undefined && typeof summary !== 'string') details.summary = 'string';
    if (!checks || typeof checks !== 'object' || typeof checks.passed !== 'boolean') details.checks = 'passed_boolean_required';
    if (model !== undefined && model !== null && typeof model !== 'string') details.model = 'string';
    if (costUsd !== undefined && costUsd !== null && !Number.isFinite(costUsd)) details.costUsd = 'number';
    if (turns !== undefined && turns !== null && !Number.isInteger(turns)) details.turns = 'integer';
    if (Object.keys(details).length) return validation(res, details);

    const dir = runDir(run.id);
    const base = readJson(join(dir, 'base.json'), {});
    const changes = computeChanges(run.workdir, base);
    const changedFiles = changes.map(({ path, status }) => ({ path, status }));
    const output = typeof checks.output === 'string' ? checks.output : String(checks.output ?? '');
    const text = summary ?? '';
    const touchedProtected = changes.some((c) => c.path.startsWith(PROTECTED_PREFIX));

    let runStatus, taskStatus, comment;
    if (touchedProtected) {
      runStatus = 'failed'; taskStatus = 'todo';
      comment = 'Отклонено автоматически: изменены защищённые тесты';
    } else if (checks.passed === false) {
      runStatus = 'failed'; taskStatus = 'todo';
      comment = `${text}\n\nПроверки не прошли:\n\`\`\`\n${tail(output, 30)}\n\`\`\``.trim();
    } else {
      runStatus = 'awaiting_review'; taskStatus = 'review';
      comment = text.trim() || 'Работа сдана на проверку.';
    }

    tx(db, () => {
      db.prepare(`UPDATE runs SET status = ?, changed_files = ?, summary = ?, checks_passed = ?, checks_output = ?,
                  model = ?, cost_usd = ?, turns = ?, finished_at = ? WHERE id = ?`)
        .run(runStatus, JSON.stringify(changedFiles), text, checks.passed ? 1 : 0, output,
          model ?? null, costUsd ?? null, turns ?? null, now(), run.id);
      store.moveTask(run.task_id, taskStatus);
      store.addComment(run.task_id, req.user.id, comment);
    });
    if (runStatus === 'awaiting_review') {
      const submitted = Object.fromEntries(changes.map((c) => [c.path, c.hash]));
      writeFileSync(join(dir, 'submitted.json'), JSON.stringify(submitted, null, 2));
    }
    reply(res, run.task_id, run.id);
  });

  // approve: только admin; сверка workdir и живой игры, затем перенос файлов.
  r.post('/tasks/:id/approve', requireRole('admin'), (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    const run = reviewRun.get(t.id);
    if (!run) return conflict(res, 'no_run_to_review');
    const dir = runDir(run.id);
    const base = readJson(join(dir, 'base.json'), {});
    const submitted = readJson(join(dir, 'submitted.json'), {});
    const changes = computeChanges(run.workdir, base);

    const current = Object.fromEntries(changes.map((c) => [c.path, c.hash]));
    const drift = [...new Set([...Object.keys(current), ...Object.keys(submitted)])]
      .filter((p) => !(p in current) || !(p in submitted) || current[p] !== submitted[p])
      .sort();
    if (drift.length) return conflict(res, 'workdir_changed', { files: drift });

    const baseChanged = changes
      .filter((c) => hashFile(absOf(gameDir, c.path)) !== (c.status === 'added' ? null : base[c.path]))
      .map((c) => c.path);
    if (baseChanged.length) return conflict(res, 'base_changed', { files: baseChanged });

    const backupDir = join(pipelineDir, 'backups', String(run.id));
    for (const c of changes) {
      if (c.status === 'added') continue;
      const dst = absOf(backupDir, c.path);
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(absOf(gameDir, c.path), dst);
    }
    for (const c of changes) {
      const live = absOf(gameDir, c.path);
      if (c.status === 'deleted') {
        rmSync(live, { force: true });
      } else {
        mkdirSync(dirname(live), { recursive: true });
        copyFileSync(absOf(run.workdir, c.path), live);
      }
    }
    tx(db, () => {
      db.prepare("UPDATE runs SET status = 'approved' WHERE id = ?").run(run.id);
      store.moveTask(t.id, 'done');
      store.addComment(t.id, req.user.id, `Принято, применено файлов: ${changes.length}`);
    });
    reply(res, t.id, run.id);
  });

  // reject: только admin, причина обязательна. Живая игра не трогается.
  r.post('/tasks/:id/reject', requireRole('admin'), (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    const { reason } = req.body || {};
    if (!isNonEmpty(reason)) return validation(res, { reason: 'required' });
    const run = reviewRun.get(t.id);
    if (!run) return conflict(res, 'no_run_to_review');
    tx(db, () => {
      db.prepare("UPDATE runs SET status = 'rejected' WHERE id = ?").run(run.id);
      store.moveTask(t.id, 'todo');
      store.addComment(t.id, req.user.id, `Возвращено: ${reason.trim()}`);
    });
    reply(res, t.id, run.id);
  });

  // diff: любой авторизованный.
  r.get('/runs/:id/diff', (req, res) => {
    const id = parseId(req.params.id);
    const run = id && getRun.get(id);
    if (!run) return notFound(res);
    const files = serializeRun(run).changedFiles;
    const beforeRoot = run.status === 'approved' ? join(pipelineDir, 'backups', String(run.id)) : gameDir;
    res.json({
      files: files.map(({ path, status }) => ({
        path,
        status,
        before: status === 'added' ? null : readText(absOf(beforeRoot, path)),
        after: status === 'deleted' ? null : readText(absOf(run.workdir, path)),
      })),
    });
  });

  return r;
}
