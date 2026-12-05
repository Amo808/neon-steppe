// Запуск агента из трекера и лента прогонов: POST /api/pipeline/run, GET /api/pipeline/status, GET /api/runs.
// Настоящий раннер не запускается: команда подменяется через опцию createApp.runnerCommand.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';

let ctx;
const calls = [];
let longRun = false;

async function waitFor(fn, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'dreams-runapi-'));
  const gameDir = join(root, 'game');
  mkdirSync(join(gameDir, 'src'), { recursive: true });
  writeFileSync(join(gameDir, 'src', 'config.js'), 'export const V = 1;\n');
  const pipelineDir = join(root, '.pipeline');
  mkdirSync(pipelineDir, { recursive: true });
  writeFileSync(join(pipelineDir, 'ledger.jsonl'), [
    { runId: 1, role: 'developer', turns: 10, costUsd: 0.5, durationMs: 1000 },
    { runId: 1, role: 'reviewer', turns: 3, costUsd: 0.25, durationMs: 400 },
  ].map((e) => JSON.stringify(e)).join('\n') + '\nне json\n');

  // Подставная команда: живёт ~700 мс и выходит.
  const runnerCommand = ({ port, taskId }) => {
    calls.push({ port, taskId });
    const ms = longRun ? 30000 : 700; // долгий процесс для проверки «Остановить»
    return { cmd: process.execPath, args: ['-e', `setTimeout(() => {}, ${ms})`] };
  };
  const { app, seed } = createApp({ dbPath: ':memory:', gameDir, pipelineDir, runnerCommand });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (headers) => async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const login = async (l, p) => {
    const res = await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: l, password: p }),
    });
    return call({ cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') });
  };
  ctx = {
    pipelineDir,
    server, port: server.address().port,
    anon: call({}),
    admin: await login('admin', 'admin123'),
    member: await login('member', 'member123'),
    agent: call({ authorization: `Bearer ${seed.agentToken}` }),
  };
});

after(() => new Promise((r) => ctx.server.close(r)));

test('без входа 401, участник и агент получают 403 на запуск', async () => {
  assert.equal((await ctx.anon('POST', '/api/pipeline/run')).status, 401);
  assert.equal((await ctx.anon('GET', '/api/runs')).status, 401);
  const m = await ctx.member('POST', '/api/pipeline/run');
  assert.equal(m.status, 403);
  assert.equal(m.body.error, 'forbidden');
  assert.equal((await ctx.agent('POST', '/api/pipeline/run')).status, 403);
  assert.equal(calls.length, 0);
});

test('админ запускает: 202, статус running, повтор 409 already_running, после выхода снова можно', async () => {
  const st0 = await ctx.member('GET', '/api/pipeline/status');
  assert.deepEqual(st0.body, { running: false, startedAt: null });

  const r = await ctx.admin('POST', '/api/pipeline/run');
  assert.equal(r.status, 202);
  assert.deepEqual(r.body, { started: true });
  assert.equal(calls.at(-1).port, ctx.port, 'раннер получает порт этого сервера');
  assert.equal(calls.at(-1).taskId, null);

  const st1 = await ctx.admin('GET', '/api/pipeline/status');
  assert.equal(st1.body.running, true);
  assert.match(st1.body.startedAt, /^\d{4}-\d{2}-\d{2}T/);

  const again = await ctx.admin('POST', '/api/pipeline/run');
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'conflict');
  assert.equal(again.body.reason, 'already_running');

  assert.ok(await waitFor(async () => !(await ctx.admin('GET', '/api/pipeline/status')).body.running), 'процесс завершился');
  const r2 = await ctx.admin('POST', '/api/pipeline/run');
  assert.equal(r2.status, 202);
  assert.ok(await waitFor(async () => !(await ctx.admin('GET', '/api/pipeline/status')).body.running));
});

test('запуск по конкретной карточке: taskId проверяется и передаётся раннеру', async () => {
  const bad = await ctx.admin('POST', '/api/pipeline/run', { taskId: 12345 });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'validation');
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'Карточка для запуска', status: 'todo', agentTask: true })).body.task;
  const r = await ctx.admin('POST', '/api/pipeline/run', { taskId: t.id });
  assert.equal(r.status, 202);
  assert.equal(calls.at(-1).taskId, t.id);
  assert.ok(await waitFor(async () => !(await ctx.admin('GET', '/api/pipeline/status')).body.running));
  await ctx.admin('POST', `/api/tasks/${t.id}/archive`);
});

test('остановка: 409 если не запущен, участнику 403, админ останавливает и прогон running закрывается', async () => {
  assert.equal((await ctx.admin('POST', '/api/pipeline/stop')).status, 409);
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'Долгая', status: 'todo', agentTask: true })).body.task;
  const claim = await ctx.agent('POST', `/api/tasks/${t.id}/claim`);
  assert.equal(claim.status, 200);
  longRun = true;
  const started = await ctx.admin('POST', '/api/pipeline/run');
  assert.equal(started.status, 202);
  assert.equal((await ctx.member('POST', '/api/pipeline/stop')).status, 403);
  const stop = await ctx.admin('POST', '/api/pipeline/stop');
  assert.equal(stop.status, 200);
  assert.equal(stop.body.stopped, true);
  assert.deepEqual(stop.body.runs, [claim.body.run.id]);
  assert.equal((await ctx.admin('GET', '/api/pipeline/status')).body.running, false);
  longRun = false;
  const d = (await ctx.admin('GET', `/api/tasks/${t.id}`)).body;
  assert.equal(d.task.status, 'todo');
  assert.equal(d.runs.at(-1).status, 'failed');
  assert.match(d.comments.at(-1).body, /остановлен админом/);
  await ctx.admin('POST', `/api/tasks/${t.id}/archive`);
});

test('GET /api/runs: все прогоны с названием задачи, без путей и длинных текстов', async () => {
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'Монеты', status: 'todo', agentTask: true })).body.task;
  const claim = await ctx.agent('POST', `/api/tasks/${t.id}/claim`);
  assert.equal(claim.status, 200);
  await ctx.agent('POST', `/api/runs/${claim.body.run.id}/submit`, { summary: 'готово', checks: { passed: true, output: 'ok' }, costUsd: 0.75, turns: 13 });

  const list = await ctx.agent('GET', '/api/runs');
  assert.equal(list.status, 200);
  const run = list.body.runs.find((x) => x.taskId === t.id);
  assert.equal(run.taskId, t.id);
  assert.equal(run.taskTitle, 'Монеты');
  assert.equal(run.status, 'awaiting_review');
  assert.equal(run.costUsd, 0.75);
  assert.equal(run.workdir, undefined, 'путь копии в ленту не отдаётся');
  assert.equal(run.taskTitle, 'Монеты');
  assert.equal(run.summary, undefined, 'длинные тексты в ленту не отдаются');
});

test('GET /api/runs/:id: прогон, соседние прогоны карточки и шаги из log.md', async () => {
  const { writeFileSync: w, mkdirSync: md } = await import('node:fs');
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'С логом', status: 'todo', agentTask: true })).body.task;
  const c1 = (await ctx.agent('POST', `/api/tasks/${t.id}/claim`)).body.run;
  await ctx.agent('POST', `/api/runs/${c1.id}/submit`, { summary: 'первая', checks: { passed: true, output: '' } });
  await ctx.admin('POST', `/api/tasks/${t.id}/reject`, { reason: 'нет теста' });
  const c2 = (await ctx.agent('POST', `/api/tasks/${t.id}/claim`)).body.run;
  md(join(ctx.pipelineDir, 'runs', String(c2.id)), { recursive: true });
  w(join(ctx.pipelineDir, 'runs', String(c2.id), 'log.md'), [
    '## 2026-12-05T08:39:15.955Z Старт прогона', '', 'Задача', '',
    '## 2026-12-05T08:39:15.961Z developer: промпт', '', 'текст промпта', '',
    '## 2026-12-05T08:42:18.034Z developer: ответ', '', 'Код выхода: 0. Ходы: 37. Стоимость: $1.1548. Длительность: 182.1 с.', '',
    '## 2026-12-05T08:42:28.509Z Проверки: node --test', '', 'Код выхода: 1. Итог: красные.', '~~~~', '# tests 5', '# pass 4', '# fail 1', '~~~~',
    '## 2026-12-05T08:42:58.893Z Вердикт ревьюера: fail', '', 'замечания',
  ].join(String.fromCharCode(10)));
  assert.equal((await ctx.member('GET', '/api/runs/99999')).status, 404);
  const r = await ctx.member('GET', `/api/runs/${c2.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.run.id, c2.id);
  assert.equal(r.body.run.taskTitle, 'С логом');
  assert.equal(r.body.run.workdir, undefined);
  assert.equal(r.body.attempt, 2);
  assert.equal(r.body.prevRunId, c1.id);
  assert.equal(r.body.nextRunId, null);
  assert.deepEqual(r.body.steps.map((s) => s.kind), ['start', 'prompt', 'answer', 'checks', 'verdict']);
  assert.deepEqual(r.body.steps[2].meta, { exitCode: 0, turns: 37, costUsd: 1.1548, durationS: 182.1 });
  assert.equal(r.body.steps[3].meta.passed, false);
  assert.equal(r.body.steps[3].meta.fail, 1);
  assert.equal(r.body.steps[4].meta.verdict, 'fail');
  const first = await ctx.member('GET', `/api/runs/${c1.id}`);
  assert.equal(first.body.nextRunId, c2.id);
  assert.deepEqual(first.body.steps, []);
});
