// Контракт. Исполнитель и агенты конвейера этот файл не правят.
import { createRun, step } from '../../src/sim.js';

export function autopilot(state) {
  if (state.onGround) return { gas: true, brake: false };
  if (state.pitch < -0.2) return { gas: true, brake: false };
  if (state.pitch > 0.2) return { gas: false, brake: true };
  return { gas: false, brake: false };
}

export function drive(upgrades, maxSeconds = 300, policy = autopilot) {
  const state = createRun({ upgrades });
  const maxSteps = maxSeconds * 60;
  for (let i = 0; i < maxSteps && state.status === 'running'; i++) {
    step(state, policy(state), 1 / 60);
  }
  return state;
}
