// Контракт. Исполнитель этот файл не правит.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.mjs';

let ctx, admin, member;
before(async () => {
  ctx = await boot();
  admin = (await ctx.login('admin', 'admin123')).api;
  member = (await ctx.login('member', 'member123')).api;
});
after(() => ctx.close());

test('вход: неверный пароль 401, без cookie 401, me возвращает роль', async () => {
  assert.equal((await ctx.login('admin', 'wrong')).status, 401);
  assert.equal((await ctx.anon('GET', '/api/auth/me')).status, 401);
  assert.equal((await ctx.anon('GET', '/api/tasks')).status, 401);
  const me = await admin('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'admin');
  assert.equal(me.body.user.pass_hash, undefined);
  assert.equal((await member('GET', '/api/auth/me')).body.user.role, 'member');
});

test('админка: участнику 403, админ создаёт, меняет роль, отключает', async () => {
  const body = { login: 'dana', name: 'Дана', password: 'secret1', role: 'member' };
  assert.equal((await member('POST', '/api/users', body)).status, 403);
  assert.equal((await admin('POST', '/api/users', { ...body, password: '123' })).status, 400);
  assert.equal((await admin('POST', '/api/users', { ...body, role: 'agent' })).status, 400);

  const created = await admin('POST', '/api/users', body);
  assert.equal(created.status, 201);
  const id = created.body.user.id;
  assert.deepEqual(
    { login: created.body.user.login, role: created.body.user.role, active: created.body.user.active },
    { login: 'dana', role: 'member', active: true },
  );
  const dup = await admin('POST', '/api/users', body);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.reason, 'login_taken');

  const dana = await ctx.login('dana', 'secret1');
  assert.equal(dana.status, 200);

  assert.equal((await member('PATCH', `/api/users/${id}`, { role: 'admin' })).status, 403);
  const promoted = await admin('PATCH', `/api/users/${id}`, { role: 'admin' });
  assert.equal(promoted.body.user.role, 'admin');

  const list = await member('GET', '/api/users');
  assert.equal(list.status, 200);
  assert.ok(list.body.users.some((u) => u.login === 'dana'));
  assert.ok(list.body.users.every((u) => u.pass_hash === undefined));

  const off = await admin('PATCH', `/api/users/${id}`, { active: false });
  assert.equal(off.body.user.active, false);
  assert.equal((await ctx.login('dana', 'secret1')).status, 401);
  assert.equal((await dana.api('GET', '/api/auth/me')).status, 401, 'сессия отключённого недействительна');

  const self = (await admin('GET', '/api/auth/me')).body.user.id;
  assert.equal((await admin('PATCH', `/api/users/${self}`, { role: 'member' })).status, 400);
  assert.equal((await admin('PATCH', `/api/users/${self}`, { active: false })).status, 400);
});

test('задачи: создание, проверка полей, правка', async () => {
  assert.equal((await member('POST', '/api/tasks', { title: '  ' })).status, 400);
  assert.equal((await member('POST', '/api/tasks', { title: 'x', status: 'nope' })).status, 400);
  assert.equal((await member('POST', '/api/tasks', { title: 'x', dueDate: '31.12.2026' })).status, 400);
  assert.equal((await member('POST', '/api/tasks', { title: 'x', assigneeId: 99999 })).status, 400);

  const memberId = (await member('GET', '/api/auth/me')).body.user.id;
  const created = await member('POST', '/api/tasks', {
    title: 'Починить фару', description: 'Мигает на кочках', assigneeId: memberId, dueDate: '2026-12-31',
  });
  assert.equal(created.status, 201);
  const t = created.body.task;
  assert.equal(t.status, 'backlog');
  assert.equal(t.title, 'Починить фару');
  assert.equal(t.description, 'Мигает на кочках');
  assert.equal(t.assigneeId, memberId);
  assert.equal(t.dueDate, '2026-12-31');
  assert.equal(t.archived, false);
  assert.equal(t.agentTask, false);
  assert.equal(t.createdBy, memberId);

  const patched = await member('PATCH', `/api/tasks/${t.id}`, { title: 'Починить фары', assigneeId: null, dueDate: null });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.task.title, 'Починить фары');
  assert.equal(patched.body.task.assigneeId, null);
  assert.equal(patched.body.task.dueDate, null);
  assert.equal(patched.body.task.description, 'Мигает на кочках');

  assert.equal((await member('GET', '/api/tasks/99999')).status, 404);
  assert.equal((await member('PATCH', '/api/tasks/99999', { title: 'a' })).status, 404);
});

test('задачи: перемещение и порядок в колонке', async () => {
  const mk = async (title) => (await member('POST', '/api/tasks', { title, status: 'todo' })).body.task;
  const a = await mk('A'), b = await mk('B'), c = await mk('C');
  const col = async (status) => (await member('GET', '/api/tasks')).body.tasks
    .filter((x) => x.status === status).sort((x, y) => x.position - y.position).map((x) => x.title);
  assert.deepEqual((await col('todo')).slice(-3), ['A', 'B', 'C']);

  const moved = await member('POST', `/api/tasks/${c.id}/move`, { status: 'todo', position: 0 });
  assert.equal(moved.status, 200);
  assert.equal((await col('todo'))[0], 'C');

  const toProgress = await member('POST', `/api/tasks/${a.id}/move`, { status: 'in_progress' });
  assert.equal(toProgress.body.task.status, 'in_progress');
  const todo = (await member('GET', '/api/tasks')).body.tasks.filter((x) => x.status === 'todo');
  assert.deepEqual(todo.map((x) => x.position).sort((x, y) => x - y), todo.map((_, i) => i), 'позиции без дыр');

  assert.equal((await member('POST', `/api/tasks/${b.id}/move`, { status: 'nope' })).status, 400);
  const done = await member('POST', `/api/tasks/${b.id}/move`, { status: 'done' });
  assert.equal(done.body.task.status, 'done', 'обычную задачу в done двигать можно');
});

test('задачи: архив', async () => {
  const t = (await member('POST', '/api/tasks', { title: 'В архив' })).body.task;
  const arch = await member('POST', `/api/tasks/${t.id}/archive`);
  assert.equal(arch.body.task.archived, true);
  const active = (await member('GET', '/api/tasks')).body.tasks;
  assert.ok(!active.some((x) => x.id === t.id));
  const archived = (await member('GET', '/api/tasks?archived=1')).body.tasks;
  assert.ok(archived.some((x) => x.id === t.id));
  assert.ok(archived.every((x) => x.archived === true));

  const move = await member('POST', `/api/tasks/${t.id}/move`, { status: 'todo' });
  assert.equal(move.status, 409);
  assert.equal(move.body.reason, 'archived');

  const back = await member('POST', `/api/tasks/${t.id}/unarchive`);
  assert.equal(back.body.task.archived, false);
  assert.ok((await member('GET', '/api/tasks')).body.tasks.some((x) => x.id === t.id));
});

test('комментарии', async () => {
  const t = (await member('POST', '/api/tasks', { title: 'С комментариями' })).body.task;
  assert.equal((await member('POST', `/api/tasks/${t.id}/comments`, { body: '' })).status, 400);
  const c1 = await member('POST', `/api/tasks/${t.id}/comments`, { body: 'Первый' });
  assert.equal(c1.status, 201);
  assert.equal(c1.body.comment.authorName, 'Участник');
  await admin('POST', `/api/tasks/${t.id}/comments`, { body: 'Второй' });

  const list = await member('GET', `/api/tasks/${t.id}/comments`);
  assert.deepEqual(list.body.comments.map((c) => c.body), ['Первый', 'Второй']);
  const full = await member('GET', `/api/tasks/${t.id}`);
  assert.equal(full.body.comments.length, 2);
  assert.equal(full.body.task.commentsCount, 2);
  assert.ok(Array.isArray(full.body.runs));
});
