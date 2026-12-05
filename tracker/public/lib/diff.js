// Построчный diff (LCS) и разбивка на блоки с контекстом. Без зависимостей.

const MAX_CELLS = 6_000_000;

/** [{ type: 'same'|'add'|'del', text, a, b }] — a и b: номера строк до и после (с 1) или null. */
export function diffLines(beforeText, afterText) {
  const A = beforeText == null ? [] : String(beforeText).replace(/\r\n?/g, '\n').split('\n');
  const B = afterText == null ? [] : String(afterText).replace(/\r\n?/g, '\n').split('\n');
  if (A.length && A.at(-1) === '' && beforeText !== '') A.pop();
  if (B.length && B.at(-1) === '' && afterText !== '') B.pop();

  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre += 1;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf += 1;

  const a = A.slice(pre, A.length - suf);
  const b = B.slice(pre, B.length - suf);
  const out = [];
  for (let k = 0; k < pre; k += 1) out.push({ type: 'same', text: A[k], a: k + 1, b: k + 1 });

  const n = a.length; const m = b.length;
  const mid = [];
  if (n * m > MAX_CELLS) {
    a.forEach((t) => mid.push({ type: 'del', text: t }));
    b.forEach((t) => mid.push({ type: 'add', text: t }));
  } else {
    // dp[i][j] = LCS a[i..], b[j..]
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0; let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { mid.push({ type: 'same', text: a[i] }); i += 1; j += 1; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { mid.push({ type: 'del', text: a[i] }); i += 1; }
      else { mid.push({ type: 'add', text: b[j] }); j += 1; }
    }
    while (i < n) { mid.push({ type: 'del', text: a[i] }); i += 1; }
    while (j < m) { mid.push({ type: 'add', text: b[j] }); j += 1; }
  }
  let ai = pre; let bi = pre;
  for (const l of mid) {
    if (l.type === 'same') { ai += 1; bi += 1; out.push({ ...l, a: ai, b: bi }); }
    else if (l.type === 'del') { ai += 1; out.push({ ...l, a: ai, b: null }); }
    else { bi += 1; out.push({ ...l, a: null, b: bi }); }
  }
  for (let k = 0; k < suf; k += 1) {
    ai += 1; bi += 1;
    out.push({ type: 'same', text: A[A.length - suf + k], a: ai, b: bi });
  }
  return out;
}

/** Сегменты для показа: { kind: 'lines', lines } или { kind: 'fold', lines } (свёрнутые неизменённые). */
export function foldContext(lines, context = 3) {
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, idx) => {
    if (l.type === 'same') return;
    for (let k = Math.max(0, idx - context); k <= Math.min(lines.length - 1, idx + context); k += 1) keep[k] = true;
  });
  const segs = [];
  let cur = null;
  lines.forEach((l, idx) => {
    const kind = keep[idx] ? 'lines' : 'fold';
    if (!cur || cur.kind !== kind) { cur = { kind, lines: [] }; segs.push(cur); }
    cur.lines.push(l);
  });
  // Короткие свёртки (до 4 строк) нет смысла прятать.
  return segs.map((s) => (s.kind === 'fold' && s.lines.length <= 4 ? { kind: 'lines', lines: s.lines } : s));
}

export function diffStats(lines) {
  let add = 0; let del = 0;
  for (const l of lines) { if (l.type === 'add') add += 1; else if (l.type === 'del') del += 1; }
  return { add, del };
}
