// Тест раннера конвейера с подставным агентом (без модели).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = join(ROOT, 'pipeline', 'run.mjs');
const FAKE = join(ROOT, 'pipeline', 'fake-agent.mjs');

let ctx;

before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'dreams-runner-'));
  const gameDir = join(root, 'game');
  mkdirSync(join(gameDir, 'src'), { recursive: true });
  mkdirSync(join(gameDir, 'tests', 'contract'), { recursive: true });
  writeFileSync(join(gameDir, 'src', 'config.js'), 'export const V = 1;\n');
  writeFileSync(join(gameDir, 'tests', 'contract', 'guard.test.mjs'), '// protected\n');
  // проходящий тест, чтобы `node --test` в копии точно был зелёным
  writeFileSync(join(gameDir, 'tests', 'smoke.test.mjs'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('smoke', () => assert.equal(1, 1));\n");
  const pipelineDir = join(root, '.pipeline');
  const { app, seed } = createApp({ dbPath: ':memory:', gameDir, pipelineDir });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  const loginRes = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: 'admin', password: 'admin123' }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const admin = async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  ctx = { base, gameDir, pipelineDir, token: seed.agentToken, admin, close: () => new Promise((r) => server.close(r)) };
});
after(() => ctx.close());

function runRunner(extraEnv = {}, extraArgs = []) {
  return new Promise((resolve) => {
    const env = { ...process.env, AGENT_TOKEN: ctx.token, ...extraEnv };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(process.execPath, [RUNNER, '--once', '--base', ctx.base,
      '--agent-cmd', `"${process.execPath}" "${FAKE}"`, ...extraArgs], { env, cwd: ROOT });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out, err }));
  });
}
const lastLine = (s) => s.trim().split(/\r?\n/).pop();

test('нет задач: код 0 и «нет задач»', async () => {
  const r = await runRunner();
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /нет задач/);
});

test('успешный прогон: review, awaiting_review, changedFiles, log.md, ledger.jsonl', async () => {
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'Добавить константу', description: 'Критерий: константа есть', status: 'todo', agentTask: true })).body.task;
  const r = await runRunner();
  assert.equal(r.code, 0, r.err + r.out);
  const line = JSON.parse(lastLine(r.out));
  assert.equal(line.taskId, t.id);
  assert.equal(line.status, 'awaiting_review');
  assert.equal(line.checksPassed, true);
  assert.equal(line.verdict, 'pass');

  const full = (await ctx.admin('GET', `/api/tasks/${t.id}`)).body;
  assert.equal(full.task.status, 'review');
  const run = full.runs.find((x) => x.id === line.runId) || full.task.run;
  assert.equal(run.status, 'awaiting_review');
  assert.ok(run.changedFiles.some((f) => f.path === 'src/config.js' && f.status === 'modified'));
  assert.equal(readFileSync(join(ctx.gameDir, 'src', 'config.js'), 'utf8'), 'export const V = 1;\n', 'живая игра не тронута');

  const runDir = dirname(run.workdir);
  const log = readFileSync(join(runDir, 'log.md'), 'utf8');
  assert.match(log, /# Роль/, 'промпт в логе дословно');
  assert.match(log, /Проверки: node --test/);
  const ledgerPath = join(ctx.pipelineDir, 'ledger.jsonl');
  assert.ok(existsSync(ledgerPath));
  const rows = readFileSync(ledgerPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.runId === run.id);
  assert.deepEqual(rows.map((x) => x.role), ['developer', 'reviewer']);
  assert.equal(rows[0].costUsd, 0.0123);

  const comments = full.comments.map((c) => c.body).join('\n');
  assert.match(comments, /Независимая проверка/);
  assert.match(comments, /Попыток разработчика: 1/);
});

test('ревьюер дважды fail: run failed, задача в todo, комментарий с notes', async () => {
  const t = (await ctx.admin('POST', '/api/tasks', { title: 'Отказная', status: 'todo', agentTask: true })).body.task;
  const r = await runRunner({ FAKE_VERDICT: 'fail' }, ['--task', String(t.id)]);
  assert.equal(r.code, 0, r.err + r.out);
  const line = JSON.parse(lastLine(r.out));
  assert.equal(line.status, 'failed');
  assert.equal(line.verdict, 'fail');

  const full = (await ctx.admin('GET', `/api/tasks/${t.id}`)).body;
  assert.equal(full.task.status, 'todo');
  const run = full.runs.find((x) => x.id === line.runId) || full.task.run;
  assert.equal(run.status, 'failed');
  const comments = full.comments.map((c) => c.body).join('\n');
  assert.match(comments, /Подставной отказ/);
  assert.match(comments, /Попыток разработчика: 2/);
  assert.match(comments, /Нужно от человека/);

  // вторая попытка шла в той же копии и с замечаниями
  const config = readFileSync(join(run.workdir, 'src', 'config.js'), 'utf8');
  assert.match(config, /FAKE_1/);
  assert.match(config, /FAKE_2/);
  const log = readFileSync(join(dirname(run.workdir), 'log.md'), 'utf8');
  assert.match(log, /Замечания прошлой попытки/);
});
