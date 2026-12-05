// Реплики водителя в калпаке: по событиям заезда показывается облачко с фразой.
// Только отрисовка: читает state, ничего в нём не меняет. Фраза выбирается детерминированно по счётчику.

export const QUIPS = {
  start: ['Ну, айда!', 'Жол болсун!', 'Кочуем, братцы!', 'Юрта сама себя не довезёт', 'Бисмилля, поехали'],
  bigAir: ['Уууу-хуу!', 'Лечу как беркут!', 'Мама, я в небе!', 'Где мой калпак?!', 'Эй, облака, подвиньтесь!'],
  softLand: ['Мягко сели', 'Как по маслу', 'Ишь ты, ровно!', 'Ата бы гордился'],
  hardLand: ['Ой-бой, позвоночник!', 'Кто строил эту степь?', 'Зубы на месте?'],
  cargoLost: ['Кошма улетела!', 'Э-э-э, шаңырақ!', 'Апа меня убьёт', 'Ладно, кереге новое сплетём', 'Это было ценно...'],
  eagle: ['Беркут, неси!', 'Я теперь беркутчи!', 'Держи, птичка, не урони!', 'Эх, прокачу... то есть прокатит'],
  hook: ['Аркан пошёл!', 'Ловлю коня... то есть дрон!', 'Держись, железка!', 'Как на кокпаре!'],
  release: ['Отпускаю!', 'Йе-хааа!', 'Полетели, родные!', 'Беркут, за мной!'],
  canister: ['Бензин! Рахмет, степь!', 'Живём!', 'Ещё покатаемся'],
  coins: ['Теңге звенят!', 'Богатеем!', 'На той хватит'],
  lowFuel: ['Бензин на исходе...', 'Где заправка, ата?', 'Тянем на парах', 'Ну давай, родная, ещё чуть-чуть'],
  storm: ['Буран! Держи калпак!', 'Ветер как у бабушки в ауле', 'Песок в зубах, зато весело'],
  fast: ['Арғымақ!', 'Ветер в калпаке!', 'Сто лошадей и одна арба!'],
  crash: ['Ой-бой...', 'Калпак цел, остальное купим', 'Я так и задумывал'],
  fuelOut: ['Ну всё, приехали', 'Дальше пешком, как деды'],
  finish: ['Доехали! Ставим юрту!', 'Той будет!', 'Вот это кочёвка!'],
  finishFull: ['Юрта цела! Апа будет довольна', 'Всё довезли, ни войлочка не потеряли!', 'Вот это кочёвка: груз целёхонек!'],
};

const SHOW = 2.2;   // с: сколько висит облачко
const GAP = 1.2;    // с: пауза между репликами (важные события её перебивают)

export function createQuips() {
  let prev = null;
  let cur = null;   // { text, until }
  let quietUntil = 0;
  let n = 0;
  const flags = {};

  function say(kind, t, urgent = false) {
    if (!urgent && (t < quietUntil || (cur && t < cur.until))) return;
    const list = QUIPS[kind];
    const text = list[(n * 7 + kind.length * 3) % list.length];
    n += 1;
    cur = { text, kind, until: t + SHOW };
    quietUntil = t + SHOW + GAP;
  }

  // state: состояние заезда или null; t: время, с. Возвращает текущую реплику или null.
  function update(state, t) {
    if (!state) { prev = null; cur = null; return null; }
    if (!prev || state.time < prev.time) {
      // новый заезд
      for (const k of Object.keys(flags)) delete flags[k];
      cur = null; quietUntil = 0;
      if (state.status === 'running') say('start', t, true);
      prev = snap(state);
      return cur;
    }
    const p = prev;
    if (state.status !== p.status) {
      if (state.status === 'finished') say(state.cargoKept === state.cargoTotal ? 'finishFull' : 'finish', t, true);
      else if (state.status === 'crashed') say('crash', t, true);
      else if (state.status === 'out_of_fuel') say('fuelOut', t, true);
    } else if (state.status === 'running') {
      if (state.cargoKept < p.cargoKept) say('cargoLost', t, true);
      else if ((state.eagleRides || 0) > p.eagleRides) say('eagle', t, true);
      else if (state.ropes > p.ropes) say('hook', t, true);
      else if (p.ropeOn && !state.ropeOn) say('release', t);
      else if (state.landings > p.landings && p.curAir > 1.1) say(Math.abs(state.av) > 2 ? 'hardLand' : 'softLand', t);
      else if (!state.onGround && state.curAir > 0.9 && p.curAir <= 0.9 && !state.ropeOn) say('bigAir', t);
      else if (state.canisters > p.canisters) say('canister', t);
      else if (Math.floor(state.coins / 5) > Math.floor(p.coins / 5)) say('coins', t);
      else if (!flags.lowFuel && state.fuel < state.fuelMax * 0.2) { flags.lowFuel = 1; say('lowFuel', t, true); }
      else if (!flags.storm && state.wind > 0.3) { flags.storm = 1; say('storm', t); }
      else if (state.speed > 26 && state.onGround && !flags.fastAt) { flags.fastAt = 1; say('fast', t); }
      if (state.speed < 18) flags.fastAt = 0;
    }
    prev = snap(state);
    if (cur && t > cur.until) cur = null;
    return cur;
  }

  return { update, reset() { prev = null; cur = null; } };
}

function snap(s) {
  return {
    time: s.time, status: s.status, cargoKept: s.cargoKept, ropes: s.ropes || 0, ropeOn: s.ropeOn || 0, eagleRides: s.eagleRides || 0,
    landings: s.landings, curAir: s.curAir, canisters: s.canisters || 0, coins: s.coins,
  };
}
