// Свой профиль: PATCH /api/me {name}, POST /api/me/password {oldPassword, newPassword}.
// Служебная учётка агента профиль не меняет (403). Ошибки в формате spec/tracker.md.
import { Router } from 'express';
import { denyAgent, hashPassword, publicUser, verifyPassword } from './auth.mjs';
import { isNonEmpty, validation } from './errors.mjs';

export function meRouter(db) {
  const r = Router();
  const getUser = db.prepare('SELECT * FROM users WHERE id = ?');

  r.patch('/', denyAgent, (req, res) => {
    const { name } = req.body || {};
    if (name !== undefined && !isNonEmpty(name)) return validation(res, { name: 'required' });
    if (name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name.trim(), req.user.id);
    res.json({ user: publicUser(getUser.get(req.user.id)) });
  });

  r.post('/password', denyAgent, (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const details = {};
    if (typeof oldPassword !== 'string' || !oldPassword) details.oldPassword = 'required';
    if (typeof newPassword !== 'string' || newPassword.length < 6) details.newPassword = 'min_length_6';
    if (Object.keys(details).length) return validation(res, details);
    if (!verifyPassword(oldPassword, req.user.pass_hash)) return validation(res, { oldPassword: 'wrong' });
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user.id);
    // Другие сессии пользователя закрываются, текущая остаётся.
    if (req.sid) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, req.sid);
    res.json({ ok: true });
  });

  return r;
}
