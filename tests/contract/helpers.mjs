// Контракт. Исполнитель этот файл не правит.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/app.mjs';

export async function boot() {
  const root = mkdtempSync(join(tmpdir(), 'dreams-test-'));
  const gameDir = join(root, 'game');
  mkdirSync(join(gameDir, 'src'), { recursive: true });
  mkdirSync(join(gameDir, 'tests', 'contract'), { recursive: true });
  writeFileSync(join(gameDir, 'src', 'config.js'), 'export const V = 1;\n');
  writeFileSync(join(gameDir, 'tests', 'contract', 'guard.test.mjs'), '// protected\n');
  const pipelineDir = join(root, '.pipeline');

  const { app, seed } = createApp({ dbPath: ':memory:', gameDir, pipelineDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  function client(headers = {}) {
    return async (method, path, body) => {
      const res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
      return { status: res.status, body: json, headers: res.headers };
    };
  }

  async function login(loginName, password) {
    const res = await client()('POST', '/api/auth/login', { login: loginName, password });
    if (res.status !== 200) return { status: res.status, api: null };
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    return { status: 200, user: res.body.user, api: client({ cookie }) };
  }

  return {
    base, gameDir, pipelineDir,
    anon: client(),
    login,
    agent: client({ authorization: `Bearer ${seed.agentToken}` }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
