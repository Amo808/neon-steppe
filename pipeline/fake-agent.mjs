#!/usr/bin/env node
// Подставной агент для теста раннера (--agent-cmd). Читает промпт из stdin,
// печатает JSON в формате `claude -p --output-format json`.
// PIPELINE_ROLE=developer: дописывает строку в src/config.js текущей папки.
// PIPELINE_ROLE=reviewer: вердикт pass, или fail при FAKE_VERDICT=fail.
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { prompt += d; });
process.stdin.on('end', () => {
  const role = process.env.PIPELINE_ROLE;
  let result;
  if (role === 'developer') {
    const retry = prompt.includes('# Замечания прошлой попытки');
    appendFileSync(join(process.cwd(), 'src', 'config.js'), `export const FAKE_${retry ? 2 : 1} = ${retry ? 2 : 1};\n`);
    result = [
      '## Что сделано',
      `Подставной агент дописал константу в src/config.js${retry ? ' (повторная попытка)' : ''}.`,
      '',
      '## Изменённые файлы',
      '- src/config.js: добавлена константа',
      '',
      'Готово к приёмке',
    ].join('\n');
  } else if (role === 'reviewer') {
    const fail = process.env.FAKE_VERDICT === 'fail';
    result = '```json\n' + JSON.stringify(fail
      ? { verdict: 'fail', notes: 'Подставной отказ: константа не нужна карточке' }
      : { verdict: 'pass', notes: 'ок' }) + '\n```';
  } else {
    process.stderr.write('PIPELINE_ROLE не задан\n');
    process.exit(2);
  }
  process.stdout.write(JSON.stringify({
    type: 'result', subtype: 'success', is_error: false,
    result, total_cost_usd: 0.0123, num_turns: 3, session_id: `fake-${role}-${process.pid}`,
  }) + '\n');
});
