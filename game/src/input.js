// Клавиатура и экранные кнопки -> { gas, brake }.

const GAS_KEYS = new Set(['ArrowRight', 'KeyD']);
const BRAKE_KEYS = new Set(['ArrowLeft', 'KeyA']);
const ARKAN_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);

// opts: { gasBtn, brakeBtn, onEnter }
export function createInput({ gasBtn, brakeBtn, arkanBtn, onEnter } = {}) {
  const keys = new Set();
  const gasPointers = new Set();
  const brakePointers = new Set();
  const arkanPointers = new Set();
  let override = { gas: false, brake: false, arkan: false }; // из хука __game.setInput

  function onKeyDown(e) {
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter') {
      if (!e.repeat && onEnter) {
        e.preventDefault();
        onEnter();
      }
      return;
    }
    if (GAS_KEYS.has(e.code) || BRAKE_KEYS.has(e.code) || ARKAN_KEYS.has(e.code)) {
      keys.add(e.code);
      e.preventDefault();
    }
  }
  function onKeyUp(e) {
    keys.delete(e.code);
  }
  function clearAll() {
    keys.clear();
    gasPointers.clear();
    brakePointers.clear();
    arkanPointers.clear();
    arkanBtn?.classList.remove('pressed');
    gasBtn?.classList.remove('pressed');
    brakeBtn?.classList.remove('pressed');
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearAll);

  function bindPad(btn, set) {
    if (!btn) return;
    const down = (e) => {
      e.preventDefault();
      set.add(e.pointerId);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        /* синтетические события без захвата */
      }
      btn.classList.add('pressed');
    };
    const up = (e) => {
      set.delete(e.pointerId);
      if (set.size === 0) btn.classList.remove('pressed');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindPad(gasBtn, gasPointers);
  bindPad(brakeBtn, brakePointers);
  bindPad(arkanBtn, arkanPointers);

  // Не даём странице прокручиваться и масштабироваться жестами.
  const stop = (e) => {
    if (e.target?.closest?.('button, a')) return;
    e.preventDefault();
  };
  document.addEventListener('touchmove', stop, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  return {
    get() {
      let gas = override.gas || gasPointers.size > 0;
      let brake = override.brake || brakePointers.size > 0;
      let arkan = override.arkan || arkanPointers.size > 0;
      for (const k of keys) {
        if (GAS_KEYS.has(k)) gas = true;
        if (BRAKE_KEYS.has(k)) brake = true;
        if (ARKAN_KEYS.has(k)) arkan = true;
      }
      return { gas, brake, arkan };
    },
    setOverride({ gas = false, brake = false, arkan = false } = {}) {
      override = { gas: !!gas, brake: !!brake, arkan: !!arkan };
    },
    // Сбрасывает только физический ввод; ввод из хука живёт, пока его не поменяют.
    reset() {
      clearAll();
    },
  };
}
