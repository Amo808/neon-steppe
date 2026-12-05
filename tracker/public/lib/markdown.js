// Маленький безопасный рендер Markdown: только createElement и textContent, без innerHTML.
// Поддержка: заголовки #..####, абзацы, списки (- * 1.), блоки кода ```, цитаты >, разделитель ---,
// блоки ``` и ~~~, в строке: `код`, **жирный**, *курсив*.

function inline(parent, text) {
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    const tok = m[0];
    let el;
    if (tok.startsWith('`')) { el = document.createElement('code'); el.textContent = tok.slice(1, -1); }
    else if (tok.startsWith('**')) { el = document.createElement('strong'); inline(el, tok.slice(2, -2)); }
    else { el = document.createElement('em'); inline(el, tok.slice(1, -1)); }
    parent.append(el);
    last = m.index + tok.length;
  }
  if (last < text.length) parent.append(text.slice(last));
  return parent;
}

export function renderMarkdown(src) {
  const root = document.createElement('div');
  root.className = 'md';
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  let para = [];
  const flush = () => {
    if (!para.length) return;
    root.append(inline(document.createElement('p'), para.join(' ')));
    para = [];
  };

  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      const buf = [];
      const close = fence[1] === '```' ? /^\s*```/ : /^\s*~~~/;
      i += 1;
      while (i < lines.length && !close.test(lines[i])) { buf.push(lines[i]); i += 1; }
      i += 1;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = buf.join('\n');
      pre.append(code);
      root.append(pre);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const level = Math.min(6, h[1].length + 2); // # -> h3, ## -> h4: внутри панели заголовки скромные
      root.append(inline(document.createElement(`h${level}`), h[2].trim()));
      i += 1;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); root.append(document.createElement('hr')); i += 1; continue; }
    const li = /^(\s*)([-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const list = document.createElement(ordered ? 'ol' : 'ul');
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (m) {
          const item = inline(document.createElement('li'), m[3]);
          if (m[1].length >= 2) item.className = 'nested';
          list.append(item);
          i += 1;
        } else if (/^\s{2,}\S/.test(lines[i]) && list.lastChild) {
          list.lastChild.append(' ');
          inline(list.lastChild, lines[i].trim());
          i += 1;
        } else break;
      }
      root.append(list);
      continue;
    }
    if (/^>\s?/.test(line)) {
      flush();
      const q = document.createElement('blockquote');
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i += 1; }
      inline(q, buf.join(' '));
      root.append(q);
      continue;
    }
    if (!line.trim()) { flush(); i += 1; continue; }
    para.push(line.trim());
    i += 1;
  }
  flush();
  return root;
}
