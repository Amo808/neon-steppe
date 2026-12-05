// Чтение и запись сохранения в localStorage. Битый JSON и недоступное хранилище не роняют игру.

export const SAVE_KEY = 'neon-steppe-save-v1';

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // например, запрет cookies в Safari
  }
}

// makeDefault: () => save (обычно newSave из meta.js)
export function loadSave(makeDefault) {
  const base = makeDefault();
  const ls = storage();
  if (!ls) return base;
  let raw;
  try {
    raw = ls.getItem(SAVE_KEY);
  } catch {
    return base;
  }
  if (!raw) return base;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return base;
    const num = (v, d) => (Number.isFinite(v) && v >= 0 ? v : d);
    const upgrades = { ...base.upgrades };
    if (data.upgrades && typeof data.upgrades === 'object') {
      for (const k of Object.keys(upgrades)) {
        const v = data.upgrades[k];
        if (Number.isInteger(v) && v >= 0 && v <= 3) upgrades[k] = v;
      }
    }
    const out = {
      ...base,
      money: Math.floor(num(data.money, base.money)),
      runs: Math.floor(num(data.runs, base.runs)),
      best: num(data.best, base.best),
      upgrades,
    };
    // сколько прыжков уже показана подсказка вращения (необязательное поле)
    if (Number.isFinite(data.airHints) && data.airHints > 0) out.airHints = Math.floor(data.airHints);
    return out;
  } catch {
    return base;
  }
}

export function writeSave(save) {
  const ls = storage();
  if (!ls) return false;
  try {
    ls.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  const ls = storage();
  if (!ls) return;
  try {
    ls.removeItem(SAVE_KEY);
  } catch {
    /* ничего */
  }
}
