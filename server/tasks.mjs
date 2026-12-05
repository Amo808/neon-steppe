import { Router } from 'express';
import { denyAgent } from './auth.mjs';
import { now, tx } from './db.mjs';
import { conflict, isNonEmpty, notFound, parseId, validation } from './errors.mjs';

export const STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'];

export function serializeRun(r) {
  if (!r) return null;
  let changedFiles = [];
  try { changedFiles = r.changed_files ? JSON.parse(r.changed_files) : []; } catch { changedFiles = []; }
  return {
    id: r.id, taskId: r.task_id, status: r.status, workdir: r.workdir, changedFiles,
    summary: r.summary, checksPassed: r.checks_passed === null || r.checks_passed === undefined ? null : !!r.checks_passed,
    checksOutput: r.checks_output, model: r.model, costUsd: r.cost_usd, turns: r.turns,
    startedAt: r.started_at, finishedAt: r.finished_at,
  };
}

export function serializeComment(c) {
  return { id: c.id, taskId: c.task_id, authorId: c.author_id, authorName: c.author_name ?? null, body: c.body, createdAt: c.created_at };
}

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Общие операции над задачами (используются и маршрутами конвейера). */
export function taskStore(db) {
  const q = {
    task: db.prepare('SELECT * FROM tasks WHERE id = ?'),
    commentsCount: db.prepare('SELECT COUNT(*) AS n FROM comments WHERE task_id = ?'),
    lastRun: db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY id DESC LIMIT 1'),
    column: db.prepare('SELECT id FROM tasks WHERE status = ? AND archived = 0 AND id != ? ORDER BY position, id'),
    setPos: db.prepare('UPDATE tasks SET position = ? WHERE id = ?'),
    comments: db.prepare(`SELECT c.*, u.name AS author_name FROM comments c LEFT JOIN users u ON u.id = c.author_id
                          WHERE c.task_id = ? ORDER BY c.created_at, c.id`),
    comment: db.prepare('SELECT c.*, u.name AS author_name FROM comments c LEFT JOIN users u ON u.id = c.author_id WHERE c.id = ?'),
    addComment: db.prepare('INSERT INTO comments(task_id, author_id, body, created_at) VALUES (?, ?, ?, ?)'),
    runs: db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY id'),
  };

  function serialize(t) {
    if (!t) return null;
    return {
      id: t.id, title: t.title, description: t.description, status: t.status, position: t.position,
      assigneeId: t.assignee_id, dueDate: t.due_date, archived: !!t.archived, agentTask: !!t.agent_task,
      createdBy: t.created_by, createdAt: t.created_at, updatedAt: t.updated_at,
      commentsCount: q.commentsCount.get(t.id).n, run: serializeRun(q.lastRun.get(t.id)),
    };
  }

  /** Перенумеровать колонку 0..n-1; если taskId задан, вставить его на позицию pos (по умолчанию в конец). */
  function placeInColumn(status, taskId, pos) {
    const ids = q.column.all(status, taskId ?? -1).map((r) => r.id);
    if (taskId != null) {
      const p = pos === undefined || pos === null ? ids.length : Math.max(0, Math.min(ids.length, Math.trunc(pos)));
      ids.splice(p, 0, taskId);
    }
    ids.forEach((id, i) => q.setPos.run(i, id));
  }

  /** Сменить статус задачи и поставить её в колонку (по умолчанию в конец). Вызывать внутри или вне транзакции. */
  function moveTask(taskId, status, pos, extra = {}) {
    const t = q.task.get(taskId);
    const cols = Object.keys(extra);
    db.prepare(`UPDATE tasks SET status = ?, ${cols.map((c) => `${c} = ?, `).join('')}updated_at = ? WHERE id = ?`)
      .run(status, ...cols.map((c) => extra[c]), now(), taskId);
    placeInColumn(status, taskId, pos);
    if (t.status !== status) placeInColumn(t.status, null);
  }

  function addComment(taskId, authorId, body) {
    const info = q.addComment.run(taskId, authorId, body, now());
    return serializeComment(q.comment.get(info.lastInsertRowid));
  }

  return {
    get: (id) => q.task.get(id),
    serialize,
    serializeById: (id) => serialize(q.task.get(id)),
    placeInColumn,
    moveTask,
    addComment,
    comments: (taskId) => q.comments.all(taskId).map(serializeComment),
    runs: (taskId) => q.runs.all(taskId).map(serializeRun),
  };
}

export function tasksRouter(db, store) {
  const r = Router();
  const userExists = db.prepare('SELECT 1 FROM users WHERE id = ?');

  // Белый список полей: всё прочее из тела игнорируется.
  function checkFields(body, details, { creating }) {
    const out = {};
    if (creating || body.title !== undefined) {
      if (!isNonEmpty(body.title)) details.title = 'required';
      else out.title = body.title.trim();
    }
    if (body.description !== undefined) {
      if (body.description !== null && typeof body.description !== 'string') details.description = 'string';
      else out.description = body.description ?? '';
    }
    if (body.assigneeId !== undefined) {
      if (body.assigneeId === null) out.assignee_id = null;
      else if (!Number.isInteger(body.assigneeId) || !userExists.get(body.assigneeId)) details.assigneeId = 'unknown_user';
      else out.assignee_id = body.assigneeId;
    }
    if (body.dueDate !== undefined) {
      if (body.dueDate === null) out.due_date = null;
      else if (!isValidDate(body.dueDate)) details.dueDate = 'format_YYYY-MM-DD';
      else out.due_date = body.dueDate;
    }
    if (body.agentTask !== undefined) {
      if (typeof body.agentTask !== 'boolean') details.agentTask = 'boolean';
      else out.agent_task = body.agentTask ? 1 : 0;
    }
    return out;
  }

  function loadTask(req, res) {
    const id = parseId(req.params.id);
    const t = id && store.get(id);
    if (!t) { notFound(res); return null; }
    return t;
  }

  r.get('/', (req, res) => {
    const archived = req.query.archived === '1' ? 1 : 0;
    const order = STATUSES.map((s, i) => `WHEN '${s}' THEN ${i}`).join(' ');
    const rows = db.prepare(`SELECT * FROM tasks WHERE archived = ? ORDER BY CASE status ${order} ELSE 99 END, position, id`).all(archived);
    res.json({ tasks: rows.map(store.serialize) });
  });

  r.post('/', denyAgent, (req, res) => {
    const body = req.body || {};
    const details = {};
    const f = checkFields(body, details, { creating: true });
    const status = body.status === undefined ? 'backlog' : body.status;
    if (!STATUSES.includes(status)) details.status = 'invalid';
    if (Object.keys(details).length) return validation(res, details);
    const ts = now();
    const pos = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE status = ? AND archived = 0').get(status).n;
    const info = db.prepare(`INSERT INTO tasks(title, description, status, position, assignee_id, due_date, archived, agent_task, created_by, created_at, updated_at)
                             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`)
      .run(f.title, f.description ?? '', status, pos, f.assignee_id ?? null, f.due_date ?? null, f.agent_task ?? 0, req.user.id, ts, ts);
    res.status(201).json({ task: store.serializeById(info.lastInsertRowid) });
  });

  r.get('/:id', (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    res.json({ task: store.serialize(t), comments: store.comments(t.id), runs: store.runs(t.id) });
  });

  r.patch('/:id', denyAgent, (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    const details = {};
    const f = checkFields(req.body || {}, details, { creating: false });
    if (Object.keys(details).length) return validation(res, details);
    const cols = Object.keys(f);
    if (cols.length) {
      db.prepare(`UPDATE tasks SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...cols.map((c) => f[c]), now(), t.id);
    }
    res.json({ task: store.serializeById(t.id) });
  });

  r.post('/:id/move', denyAgent, (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    const { status, position } = req.body || {};
    if (t.archived) return conflict(res, 'archived');
    if (!STATUSES.includes(status)) return validation(res, { status: 'invalid' });
    if (position !== undefined && position !== null && !Number.isFinite(position)) return validation(res, { position: 'number' });
    if (t.agent_task && (t.status === 'review' || status === 'done')) return conflict(res, 'review_gate');
    tx(db, () => store.moveTask(t.id, status, position));
    res.json({ task: store.serializeById(t.id) });
  });

  r.post('/:id/archive', denyAgent, (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    if (!t.archived) {
      tx(db, () => {
        db.prepare('UPDATE tasks SET archived = 1, updated_at = ? WHERE id = ?').run(now(), t.id);
        store.placeInColumn(t.status, null);
      });
    }
    res.json({ task: store.serializeById(t.id) });
  });

  r.post('/:id/unarchive', denyAgent, (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    if (t.archived) {
      tx(db, () => {
        db.prepare('UPDATE tasks SET archived = 0, updated_at = ? WHERE id = ?').run(now(), t.id);
        store.placeInColumn(t.status, t.id);
      });
    }
    res.json({ task: store.serializeById(t.id) });
  });

  r.get('/:id/comments', (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    res.json({ comments: store.comments(t.id) });
  });

  r.post('/:id/comments', (req, res) => {
    const t = loadTask(req, res);
    if (!t) return;
    const { body } = req.body || {};
    if (!isNonEmpty(body)) return validation(res, { body: 'required' });
    res.status(201).json({ comment: store.addComment(t.id, req.user.id, body.trim()) });
  });

  return r;
}
