# Игра «Неоновая степь»: правила для агента

Ты в папке игры (или её копии для одного прогона конвейера). Всё, что нужно, находится здесь. Вверх по дереву не ходи.

## Устройство
- `index.html`: одна страница, один canvas. `src/main.js`: экраны, цикл с шагом 1/60, сохранение, хуки `window.advanceTime(ms)`, `window.render_game_to_text()`, `window.__game` (`startRun`, `setInput({gas,brake})`, `buy`, `goto`).
- `src/config.js`: все числа (трасса, физика, груз, топливо, награда, палитра). `src/track.js`: `heightAt`, `slopeAt`, `OBSTACLES`, `GAPS`, `RAMPS` через config, `makeRng(seed)`, `terrainVertices`.
- `src/sim.js`: симуляция на planck.js (`vendor/planck.mjs`, порт Box2D). Корпус + два колеса на `WheelJoint` с мотором, ящики/остовы, груз кочевья (`config.CARGO`: войлок, кереге, шаңырақ, канистра) лежит в кузове как отдельные тела и держится сеткой (уровень `straps`).
- `src/meta.js`: деньги и улучшения (`engine`, `tank`, `wheels`, `straps`, уровни 0..3).
- `src/render.js`: камера, частицы, HUD (прогресс-бар до финиша с отметкой рекорда уже есть). Рисует через арт-модуль `src/art/` (`index.js` описывает систему координат, сигнатуры `drawSky/drawParallax/drawGround/drawCar/drawCargo/drawCrate/drawFinishArch/drawOrnament/...` и порядок вызовов в кадре). Палитра `A.PAL` (`core.js`): бирюза `#2de2e6`, янтарь `#ffb347`, малиновый `#ff3d6e`, шрифт `A.FONT`. Новый рисунок: новый файл в `src/art/` + экспорт из `art/index.js`.
- `src/storage.js`, `src/input.js`: браузер.

## API симуляции (не менять сигнатуры)
```js
createRun({ upgrades }) -> state
step(state, input, dt = 1/60) -> state      // input: { gas, brake }
summarize(state) -> { distance, coins, finished, reason, reward, cargoTotal, cargoKept, cargoBonus }
// reward = floor(distance) + coins * COIN_VALUE + cargoBonus + (finished ? FINISH_BONUS : 0)
// meta.js: UPGRADES, newSave(), applyRun(save, summary), buyUpgrade(save, id)
```
Поля `state` (плоские числа/строки): `x, y, vx, vy, pitch, av, speed, onGround, fuel, fuelMax, distance, coins, time, status, endReason, engine, tank, wheels, straps`, колёса `w1x..w2w`, груз `c<i>x/y/a/lost`, `cargoKept/cargoTotal`, ящики `k<i>x/y/a/hit/broken`, полёт `airTime, curAir, maxAir, jumps, landings`.
`status`: `'running' | 'finished' | 'out_of_fuel' | 'crashed'`. Трасса `FINISH_X = 1500` м, старт `START_X = 10`.

Мир planck живёт в неперечисляемом `state._sim`. После `JSON.parse(JSON.stringify(state))` мир собирается заново по плоским полям (`getSim`). Поэтому: любое новое состояние (подобранные монеты, флаги) храни плоскими полями в `state` (например `i3taken: 1`), а не только в мире или замыкании. Новые поля добавлять можно, существующие убирать и переименовывать нельзя.

## Правила
- Логика детерминирована: без `Math.random`, `Date`, `window`, `document` в `config`, `track`, `sim`, `meta`. «Случайное» только из `makeRng(seed)` или `hash`.
- Отрисовка только читает `state` и ничего в нём не меняет. Анимация берёт время из аргумента `t`.
- Внешние силы на машину прикладываются в `step()` до `world.step` (как сопротивление воздуха: `chassis.applyForceToCenter`).
- Картинок и внешних файлов нет, всё рисуется кодом на canvas.
- Стиль: кочевая Средняя Азия (казахский орнамент, юрты), киберпанк-неон, постапокалипсис.
- Баланс закреплён контрактными тестами: без улучшений топливо кончается до финиша, с полными улучшениями автопилот финиширует.

## Тесты
- `tests/contract/`: защищённые (`sim.test.mjs`, `autopilot.mjs`), править нельзя.
- `tests/physics.test.mjs`: инварианты физики для политик-ботов из `tests/policies.mjs` (`novice` = газ всю дорогу, `careful`, `randomPlayer`, автопилот) на уровнях 0 и 3. Должен остаться зелёным.
- `tests/sim-extra.test.mjs` и твои новые `tests/*.test.mjs`.

## Проверка
`node --test` в этой папке. Зелёный до правки и после.
