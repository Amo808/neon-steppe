// createApp({ dbPath, gameDir, pipelineDir, runnerCommand? }) -> { app, db, seed } (spec/tracker.md, раздел «Сервер»).
import express from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearSessionCookie, createSession, hashPassword, newToken, publicUser, requireAuth,
  setSessionCookie, sha256, verifyPassword,
} from './auth.mjs';
import { now, openDb, tx } from './db.mjs';
import { pipelineRouter } from './pipeline.mjs';
import { runnerRouter } from './runner.mjs';
import { meRouter } from './me.mjs';
import { taskStore, tasksRouter } from './tasks.mjs';
import { usersRouter } from './users.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Заводит учётки на пустой базе и возвращает токен агента открытым текстом. */
function seedDb(db, dbPath) {
  const memory = dbPath === ':memory:';
  const tokenFile = memory ? null : join(dirname(dbPath), 'agent-token.txt');
  const empty = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;

  if (empty) {
    tx(db, () => {
      const ins = db.prepare('INSERT INTO users(login, name, pass_hash, role, active, created_at) VALUES (?, ?, ?, ?, 1, ?)');
      ins.run('admin', 'Админ', hashPassword('admin123'), 'admin', now());
      ins.run('member', 'Участник', hashPassword('member123'), 'member', now());
      ins.run('agent', 'Агент', null, 'agent', now());
    });
  }

  const agent = db.prepare("SELECT id FROM users WHERE role = 'agent' ORDER BY id LIMIT 1").get();
  let token = null;
  if (!empty && tokenFile && existsSync(tokenFile)) token = readFileSync(tokenFile, 'utf8').trim() || null;
  if (!token) {
    token = newToken();
    tx(db, () => {
      db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(agent.id);
      db.prepare('INSERT INTO api_tokens(token_hash, user_id) VALUES (?, ?)').run(sha256(token), agent.id);
    });
    if (tokenFile) writeFileSync(tokenFile, `${token}\n`);
  }
  return { agentToken: token };
}

export function createApp(opts = {}) {
  const dbPath = opts.dbPath ?? join(ROOT, 'data', 'tracker.db');
  const gameDir = resolve(opts.gameDir ?? join(ROOT, 'game'));
  const pipelineDir = resolve(opts.pipelineDir ?? join(ROOT, '.pipeline'));
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });

  const db = openDb(dbPath);
  const seed = seedDb(db, dbPath);
  const store = taskStore(db);
  const auth = requireAuth(db);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Авторизация
  app.post('/api/auth/login', (req, res) => {
    const { login, password } = req.body || {};
    const user = typeof login === 'string' ? db.prepare('SELECT * FROM users WHERE login = ?').get(login.trim()) : null;
    if (!user || !user.active || user.role === 'agent' || !verifyPassword(password, user.pass_hash)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    setSessionCookie(res, createSession(db, user.id));
    res.json({ user: publicUser(user) });
  });
  app.post('/api/auth/logout', auth, (req, res) => {
    if (req.sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sid);
    clearSessionCookie(res);
    res.json({ ok: true });
  });
  app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  app.use('/api/users', auth, usersRouter(db));
  app.use('/api/me', auth, meRouter(db));
  app.use('/api', auth, pipelineRouter(db, store, { gameDir, pipelineDir }));
  app.use('/api', auth, runnerRouter(db, store, { root: ROOT, pipelineDir, agentToken: seed.agentToken, runnerCommand: opts.runnerCommand }));
  app.use('/api/tasks', auth, tasksRouter(db, store));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  // Статика
  app.use('/game', express.static(gameDir));
  app.use('/', express.static(join(ROOT, 'tracker', 'public')));

  // Ошибки: кривой JSON -> 400 validation, прочее -> 500.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'validation', details: { body: 'invalid_json' } });
    console.error(err);
    res.status(500).json({ error: 'internal' });
  });

  return { app, db, seed };
}
