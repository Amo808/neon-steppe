export const validation = (res, details) => res.status(400).json({ error: 'validation', details });
export const notFound = (res) => res.status(404).json({ error: 'not_found' });
export const conflict = (res, reason, extra = {}) => res.status(409).json({ error: 'conflict', reason, ...extra });
export const forbidden = (res) => res.status(403).json({ error: 'forbidden' });

export const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

/** id из параметра маршрута: целое > 0 или null. */
export function parseId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}
