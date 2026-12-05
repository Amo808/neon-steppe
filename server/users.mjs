import { Router } from 'express';
import { hashPassword, publicUser, requireRole } from './auth.mjs';
import { now } from './db.mjs';
import { conflict, isNonEmpty, notFound, parseId, validation } from './errors.mjs';

const HUMAN_ROLES = ['member', 'admin'];

export function usersRouter(db) {
  const r = Router();
  const getUser = db.prepare('SELECT * FROM users WHERE id = ?');

  r.get('/', (req, res) => {
    const users = db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser);
    res.json({ users });
  });

  r.post('/', requireRole('admin'), (req, res) => {
    const { login, name, password, role } = req.body || {};
    const details = {};
    if (!isNonEmpty(login)) details.login = 'required';
    if (!isNonEmpty(name)) details.name = 'required';
    if (typeof password !== 'string' || password.length < 6) details.password = 'min_length_6';
    if (!HUMAN_ROLES.includes(role)) details.role = 'invalid';
    if (Object.keys(details).length) return validation(res, details);
    const l = login.trim();
    if (db.prepare('SELECT 1 FROM users WHERE login = ?').get(l)) return conflict(res, 'login_taken');
    const info = db.prepare('INSERT INTO users(login, name, pass_hash, role, active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(l, name.trim(), hashPassword(password), role, now());
    res.status(201).json({ user: publicUser(getUser.get(info.lastInsertRowid)) });
  });

  r.patch('/:id', requireRole('admin'), (req, res) => {
    const id = parseId(req.params.id);
    const user = id && getUser.get(id);
    if (!user) return notFound(res);
    const { name, role, active, password } = req.body || {};
    const details = {};
    if (name !== undefined && !isNonEmpty(name)) details.name = 'required';
    if (role !== undefined && !HUMAN_ROLES.includes(role)) details.role = 'invalid';
    if (active !== undefined && typeof active !== 'boolean') details.active = 'boolean';
    if (password !== undefined && (typeof password !== 'string' || password.length < 6)) details.password = 'min_length_6';
    if (user.role === 'agent' && (role !== undefined || password !== undefined)) details.user = 'agent_is_service_account';
    if (user.id === req.user.id) {
      if (role !== undefined && role !== user.role) details.role = 'cannot_change_own_role';
      if (active === false) details.active = 'cannot_disable_self';
    }
    if (Object.keys(details).length) return validation(res, details);

    if (name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name.trim(), id);
    if (role !== undefined) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    if (active !== undefined) db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
    if (password !== undefined) db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), id);
    if (active === false) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    res.json({ user: publicUser(getUser.get(id)) });
  });

  return r;
}
