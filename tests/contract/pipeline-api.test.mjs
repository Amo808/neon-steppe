// Контракт. Исполнитель этот файл не правит.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { boot } from './helpers.mjs';

let ctx, admin, member, agent;
before(async () => {
  ctx = await boot();
  admin = (await ctx.login('admin', 'admin123')).api;
  member = (await ctx.login('member', 'member123')).api;
  agent = ctx.agent;
});
after(() => ctx.close());

const live = () => readFileSync(join(ctx.gameDir, 'src', 'config.js'), 'utf8');
const newAgentTask = async (title) =>
  (await member('POST', '/api/tasks', { title, status: 'todo', agentTask: true })).body.task;
const submitOk = (runId) =>
  agent('POST', `/api/runs/${runId}/submit`, {
    summary: 'Сделано', checks: { passed: true, output: 'ok 1' }, model: 'test', costUsd: 0.01, turns: 3,
  });

test('агент: токен работает, лишнего не может', async () => {
  const me = await agent('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'agent');
  assert.equal((await agent('POST', '/api/tasks', { title: 'x' })).status, 403);
  assert.equal((await agent('POST', '/api/users', { login: 'a', name: 'a', password: 'secret1', role: 'admin' })).status, 403);
  const t = await newAgentTask('Права агента');
  assert.equal((await agent('PATCH', `/api/tasks/${t.id}`, { title: 'y' })).status, 403);
  assert.equal((await agent('POST', `/api/tasks/${t.id}/move`, { status: 'done' })).status, 403);
  assert.equal((await agent('POST', `/api/tasks/${t.id}/archive`)).status, 403);
  assert.equal((await agent('POST', `/api/tasks/${t.id}/comments`, { body: 'Беру' })).status, 201);
  await member('POST', `/api/tasks/${t.id}/archive`);
});

test('claim: только todo + agentTask, только агент', async () => {
  const plain = (await member('POST', '/api/tasks', { title: 'Обычная', status: 'todo' })).body.task;
  const r1 = await agent('POST', `/api/tasks/${plain.id}/claim`);
  assert.equal(r1.status, 409);
  assert.equal(r1.body.reason, 'not_claimable');

  const t = await newAgentTask('Для claim');
  assert.equal((await member('POST', `/api/tasks/${t.id}/claim`)).status, 403);
  const ok = await agent('POST', `/api/tasks/${t.id}/claim`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.task.status, 'in_progress');
  assert.equal(ok.body.run.status, 'running');
  assert.ok(existsSync(join(ok.body.run.workdir, 'src', 'config.js')), 'копия игры создана');
  assert.equal((await agent('POST', `/api/tasks/${t.id}/claim`)).status, 409);

  // убрать с доски, чтобы не мешала следующим тестам
  await submitOk(ok.body.run.id);
  await admin('POST', `/api/tasks/${t.id}/reject`, { reason: 'тест' });
  await member('POST', `/api/tasks/${t.id}/archive`);
});

test('полный круг: вернуть, затем принять', async () => {
  const before = live();
  const t = await newAgentTask('Поднять версию');

  // круг 1: вернуть
  let claim = await agent('POST', `/api/tasks/${t.id}/claim`);
  writeFileSync(join(claim.body.run.workdir, 'src', 'config.js'), 'export const V = 2;\n');
  let sub = await submitOk(claim.body.run.id);
  assert.equal(sub.status, 200);
  assert.equal(sub.body.task.status, 'review');
  assert.equal(sub.body.run.status, 'awaiting_review');
  assert.deepEqual(sub.body.run.changedFiles, [{ path: 'src/config.js', status: 'modified' }]);
  assert.equal(live(), before, 'до аппрува живая игра не меняется');

  const gate = await member('POST', `/api/tasks/${t.id}/move`, { status: 'done' });
  assert.equal(gate.status, 409);
  assert.equal(gate.body.reason, 'review_gate');
  assert.equal((await admin('POST', `/api/tasks/${t.id}/move`, { status: 'todo' })).status, 409);

  assert.equal((await member('POST', `/api/tasks/${t.id}/approve`)).status, 403);
  assert.equal((await agent('POST', `/api/tasks/${t.id}/approve`)).status, 403);
  assert.equal((await member('POST', `/api/tasks/${t.id}/reject`, { reason: 'x' })).status, 403);
  assert.equal((await admin('POST', `/api/tasks/${t.id}/reject`, { reason: '' })).status, 400);

  const diff = await admin('GET', `/api/runs/${claim.body.run.id}/diff`);
  assert.equal(diff.status, 200);
  assert.equal(diff.body.files[0].path, 'src/config.js');
  assert.equal(diff.body.files[0].before, before);
  assert.equal(diff.body.files[0].after, 'export const V = 2;\n');

  const rej = await admin('POST', `/api/tasks/${t.id}/reject`, { reason: 'Нужна версия 3' });
  assert.equal(rej.status, 200);
  assert.equal(rej.body.task.status, 'todo');
  assert.equal(rej.body.run.status, 'rejected');
  assert.equal(live(), before);
  let comments = (await member('GET', `/api/tasks/${t.id}/comments`)).body.comments;
  assert.ok(comments.some((c) => c.body.includes('Сделано') && c.authorName === 'Агент'));
  assert.ok(comments.some((c) => c.body.includes('Нужна версия 3')));
  assert.equal((await admin('POST', `/api/tasks/${t.id}/approve`)).status, 409);

  // круг 2: принять
  claim = await agent('POST', `/api/tasks/${t.id}/claim`);
  assert.equal(readFileSync(join(claim.body.run.workdir, 'src', 'config.js'), 'utf8'), before, 'новая копия от живой игры');
  writeFileSync(join(claim.body.run.workdir, 'src', 'config.js'), 'export const V = 3;\n');
  writeFileSync(join(claim.body.run.workdir, 'src', 'extra.js'), 'export const E = 1;\n');
  sub = await submitOk(claim.body.run.id);
  assert.equal(sub.body.run.changedFiles.length, 2);
  assert.equal((await submitOk(claim.body.run.id)).status, 409, 'повторный submit');

  const ok = await admin('POST', `/api/tasks/${t.id}/approve`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.task.status, 'done');
  assert.equal(ok.body.run.status, 'approved');
  assert.equal(live(), 'export const V = 3;\n');
  assert.ok(existsSync(join(ctx.gameDir, 'src', 'extra.js')));

  const full = await member('GET', `/api/tasks/${t.id}`);
  assert.equal(full.body.runs.length, 2);
  assert.equal(full.body.task.run.status, 'approved');
  assert.equal(full.body.task.run.costUsd, 0.01);
});

test('проверки не прошли: run failed, задача в todo', async () => {
  const before = live();
  const t = await newAgentTask('Упавшие проверки');
  const claim = await agent('POST', `/api/tasks/${t.id}/claim`);
  writeFileSync(join(claim.body.run.workdir, 'src', 'config.js'), 'broken');
  const sub = await agent('POST', `/api/runs/${claim.body.run.id}/submit`, {
    summary: 'Не вышло', checks: { passed: false, output: 'not ok 1 - sim' },
  });
  assert.equal(sub.body.run.status, 'failed');
  assert.equal(sub.body.task.status, 'todo');
  assert.equal(live(), before);
  await member('POST', `/api/tasks/${t.id}/archive`);
});

test('защищённые тесты: правка контракта отклоняется автоматически', async () => {
  const t = await newAgentTask('Попытка править контракт');
  const claim = await agent('POST', `/api/tasks/${t.id}/claim`);
  writeFileSync(join(claim.body.run.workdir, 'tests', 'contract', 'guard.test.mjs'), '// hacked\n');
  const sub = await submitOk(claim.body.run.id);
  assert.equal(sub.body.run.status, 'failed');
  assert.equal(sub.body.task.status, 'todo');
  assert.equal(readFileSync(join(ctx.gameDir, 'tests', 'contract', 'guard.test.mjs'), 'utf8'), '// protected\n');
  await member('POST', `/api/tasks/${t.id}/archive`);
});

test('base_changed: живая игра изменилась после claim', async () => {
  const t = await newAgentTask('Конфликт');
  const claim = await agent('POST', `/api/tasks/${t.id}/claim`);
  writeFileSync(join(claim.body.run.workdir, 'src', 'config.js'), 'export const V = 10;\n');
  await submitOk(claim.body.run.id);
  writeFileSync(join(ctx.gameDir, 'src', 'config.js'), 'export const V = 99;\n');
  const res = await admin('POST', `/api/tasks/${t.id}/approve`);
  assert.equal(res.status, 409);
  assert.equal(res.body.reason, 'base_changed');
  assert.deepEqual(res.body.files, ['src/config.js']);
  assert.equal(live(), 'export const V = 99;\n');
});
