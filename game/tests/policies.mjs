// Политики-боты для проверки механики и трассы. Детерминированы.
import { makeRng } from '../src/track.js';
import { autopilot } from './contract/autopilot.mjs';

// Новичок: просто держит газ всю дорогу
export const novice = () => ({ gas: true, brake: false });

// Ничего не жмёт
export const idle = () => ({ gas: false, brake: false });

// Газ с паузами: держит крейсерскую скорость, в воздухе выравнивает машину
export function careful(cruise = 13) {
  return (s) => {
    if (!s.onGround) {
      if (s.pitch < -0.12) return { gas: true, brake: false };
      if (s.pitch > 0.12) return { gas: false, brake: true };
      return { gas: false, brake: false };
    }
    return { gas: s.speed < cruise, brake: false };
  };
}

// Случайный игрок: каждые 0.2–1 с выбирает газ / ничего / тормоз, генератор с зерном
export function randomPlayer(seed = 7) {
  const rng = makeRng(seed);
  let until = -1;
  let cur = { gas: true, brake: false };
  return (s) => {
    if (s.time >= until) {
      const r = rng();
      cur = r < 0.62 ? { gas: true, brake: false } : r < 0.88 ? { gas: false, brake: false } : { gas: false, brake: true };
      until = s.time + 0.2 + rng() * 0.8;
    }
    return cur;
  };
}

export const POLICIES = {
  'новичок (газ в пол)': () => novice,
  'автопилот контракта': () => autopilot,
  'ничего не жмёт': () => idle,
  'газ с паузами': () => careful(),
  'случайный игрок': () => randomPlayer(7),
};
