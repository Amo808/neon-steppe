// Свой профиль и пароль: PATCH /api/me, POST /api/me/password. И настройки конвейера: GET /api/pipeline/config.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './contract/helpers.mjs';

let ctx;
before(async () => { ctx = await boot(); });
after(() => ctx.close());

test('без входа 401, агенту 403', async () => {
  assert.equal((await ctx.anon('PATCH', '/api/me', { name: 'X' })).status, 401);
  assert.equal((await ctx.anon('POST', '/api/me/password', {})).status, 401);
  assert.equal((await ctx.agent('PATCH', '/api/me', { name: 'X' })).status, 403);
  assert.equal((await ctx.agent('POST', '/api/me/password', { oldPassword: 'a', newPassword: 'bbbbbb' })).status, 403);
});

test('PATCH /api/me меняет только имя, пустое имя 400, лишние поля игнорируются', async () => {
  const { api } = await ctx.login('member', 'member123');
  const bad = await api('PATCH', '/api/me', { name: '  ' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'validation');
  assert.equal(bad.body.details.name, 'required');
  const ok = await api('PATCH', '/api/me', { name: ' Дана ', role: 'admin', login: 'root' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.name, 'Дана');
  assert.equal(ok.body.user.role, 'member');
  assert.equal(ok.body.user.login, 'member');
  assert.equal((await api('GET', '/api/auth/me')).body.user.name, 'Дана');
});

test('POST /api/me/password: проверка старого, длина нового, вход с новым паролем', async () => {
  const { api } = await ctx.login('member', 'member123');
  const empty = await api('POST', '/api/me/password', {});
  assert.equal(empty.status, 400);
  assert.deepEqual(Object.keys(empty.body.details).sort(), ['newPassword', 'oldPassword']);
  const short = await api('POST', '/api/me/password', { oldPassword: 'member123', newPassword: '123' });
  assert.equal(short.body.details.newPassword, 'min_length_6');
  const wrong = await api('POST', '/api/me/password', { oldPassword: 'nope', newPassword: 'newpass1' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.details.oldPassword, 'wrong');
  const other = await ctx.login('member', 'member123');
  const ok = await api('POST', '/api/me/password', { oldPassword: 'member123', newPassword: 'newpass1' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { ok: true });
  assert.equal((await api('GET', '/api/auth/me')).status, 200, 'текущая сессия остаётся');
  assert.equal((await other.api('GET', '/api/auth/me')).status, 401, 'другие сессии закрываются');
  assert.equal((await ctx.login('member', 'member123')).status, 401);
  assert.equal((await ctx.login('member', 'newpass1')).status, 200);
});

test('GET /api/pipeline/config: только админ, токен не отдаётся', async () => {
  const admin = (await ctx.login('admin', 'admin123')).api;
  const member = (await ctx.login('member', 'newpass1')).api;
  assert.equal((await member('GET', '/api/pipeline/config')).status, 403);
  const r = await admin('GET', '/api/pipeline/config');
  assert.equal(r.status, 200);
  assert.equal(r.body.limits.maxTurns, 40);
  assert.equal(r.body.agent.tokenSet, true);
  assert.ok(!JSON.stringify(r.body).match(/[0-9a-f]{64}/), 'в ответе нет токена');
  assert.equal(r.body.cost.totalUsd, 0);
});
