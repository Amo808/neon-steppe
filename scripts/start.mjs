// npm start: ставит зависимости при их отсутствии и запускает сервер.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

if (!existsSync(join(root, 'node_modules', 'express'))) {
  console.log('Нет node_modules/express, выполняю npm install...');
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error('npm install завершился с ошибкой');
    process.exit(r.status || 1);
  }
}

await import(pathToFileURL(join(root, 'server', 'index.mjs')).href);
