// Арт-модуль «Неоновая степь». ES-модуль без зависимостей, без картинок, детерминированный:
// всё «случайное» берётся из hash(x) / hash2(a, b), Math.random не используется.
//
// СИСТЕМА КООРДИНАТ
//   Все координаты в пикселях экрана (CSS px). ctx уже масштабирован на devicePixelRatio
//   (ctx.setTransform(dpr,0,0,dpr,0,0)); модуль сам читает масштаб из ctx, чтобы кэш был чётким.
//   Ось X вправо, ось Y ВНИЗ (как у canvas). Углы в радианах в системе canvas:
//   положительный angle поворачивает по часовой стрелке на экране.
//   Перевод из мировой физики (Y вверх, плюс = против часовой): angleScreen = -pitchWorld,
//   yScreen = horizonY - (yWorld - camY) * pxPerMeter.
//   t: время в секундах (только для анимации: мерцание, дым, колыхание травы).
//
// СИГНАТУРЫ
//   drawSky(ctx, vw, vh, t)                                  небо, звёзды, солнце в дымке (кэш)
//   drawParallax(ctx, camX, vw, vh, t)                       4 слоя: горы, ЛЭП, руины, стойбище (кэш кусками 512 px)
//   drawGround(ctx, heightAtPx, camX, vw, vh, t)             heightAtPx(xScreen) -> yScreen поверхности;
//                                                            не число (NaN/Infinity) = провал, земли нет
//   drawCar(ctx, {x, y, angle, w1:{x,y,a}, w2:{x,y,a}, scale, gas, brake}, t)
//       x, y = центр корпуса; w1 заднее, w2 переднее колесо (центр и угол поворота колеса a);
//       scale = px на единицу корпуса; корпус повторяет физику config.js: 1 м = CAR_GEOM.unitsPerMeter (42),
//       центр = центр тела planck, значит scale = pxPerMeter / 42 (оси колёс axleRear/axleFront, площадка deckY)
//   carToScreen(car, lx, ly) -> {x, y, angle}                точка корпуса на экран
//   drawCargo(ctx, kind, {x, y, angle, scale, lost, fit}, t) kind: 'felt' | 'kerege' | 'shanyrak' | 'canister',
//                                                            x, y = центр; размеры CARGO_SIZE[kind] * scale;
//                                                            fit:true подгоняет рисунок под тело из config.CARGO (CARGO_FIT)
//   drawCrate(ctx, {x, y, w, h, angle, broken}, t)           ящик, x, y = центр
//   drawWreck(ctx, {x, y, w, h, angle}, t)                   остов машины, x, y = середина основания
//   drawFinishArch(ctx, x, groundY, scale, t)                арка «МӘРЕ», x = центр, groundY = земля
//   drawOrnament(ctx, x, y, size, color, lineWidth?)         қошқар мүйіз
//   drawCoin(ctx, {x, y, r, spin, phase}, t)                 монета на трассе, бирюзовая с орнаментом, x, y = центр
//   drawFuelCan(ctx, {x, y, size, angle}, t)                 канистра на трассе, янтарная, size = высота в px
//   drawMilepost(ctx, {x, y, h, label}, t)                  столб с метрами, x = ось, y = земля, h = высота стойки
//   drawWarningSign(ctx, {x, y, size, text}, t)             знак «ҚАУІП», size = высота треугольника
//   roadsidePlan({startX, finishX, ramps, gaps, obstacles}) -> {posts:[{x,d}], signs:[{x,rampX}]} (мировые м)
//   drawPostFx(ctx, vw, vh, t, {grain, grainAlpha, flash})   виньетка, зерно, вспышка удара
//   drawStorm(ctx, vw, vh, t, {level, push, camX})           пыльная буря: пелена, полосы ветра, песчинки (после частиц)
//   createParticles(seed?) / emitDust(p, x, y, speed) / emitSparks(p, x, y, count?) /
//   emitLanding(p, x, y, power0..1) / updateParticles(p, dt) / shiftParticles(p, dx, dy) / drawParticles(ctx, p)
//       частицы живут в экранных координатах: при сдвиге камеры вызывать shiftParticles(p, -dCamX, -dCamY)
//
// ПОРЯДОК ВЫЗОВОВ В КАДРЕ
//   drawSky -> drawParallax -> drawFinishArch -> drawGround -> drawCrate* -> drawCargo (упавший, lost:true)
//   -> drawCar -> drawCargo (в кузове: позиции из физики) -> drawParticles -> drawPostFx -> HUD
// При смене размера окна кэш пересобирается сам (ключ включает vw, vh, dpr); clearArtCache() сбрасывает вручную.
export { PAL, FONT, hash, hash2 } from './core.js';
export { drawOrnament, drawOrnamentBand } from './ornament.js';
export { drawSky, drawParallax, drawGround, clearArtCache } from './world.js';
export { drawCar, drawWheel, carToScreen, CAR_GEOM } from './car.js';
export { drawCargo, drawCrate, drawWreck, drawFinishArch, CARGO_SIZE, CARGO_FIT } from './props.js';
export { drawCoin, drawFuelCan } from './pickups.js';
export { drawMilepost, drawWarningSign, roadsidePlan, SIGN_BEFORE } from './roadside.js';
export { drawStorm } from './storm.js';
// Кочевые декорации фона (yurt.js): юрта, конь, верблюд, балбал, ворота, ковры, мазар, лодка; живые дым/огонь/флаг
export { drawYurt as drawYurtProp, drawHorse, drawCamel, drawBalbal, drawGate, drawMazar, drawBoat, drawSmoke, drawFire, drawFlag } from './yurt.js';
export { drawAnchor, drawRope, drawEagle } from './arkan.js';
export { drawQuip } from './quip.js';
export { createParticles, emitDust, emitSparks, emitLanding, updateParticles, shiftParticles, drawParticles, drawPostFx } from './fx.js';
// Обучение прыжку (tutorial.js):
//   drawTutorialSign(ctx, {x, y, size, lines}, t)           щит «Держи нос ровно» перед первым трамплином, y = земля
//   drawLandingGauge(ctx, {x, y, r, ground, pitch, risk, zones, alpha}, t)  индикатор приземления над машиной;
//       ground/pitch: экранные углы, risk: 'safe'|'edge'|'crash', zones: {safeUp, crashUp, safeDown, crashDown}
//   drawAirHint(ctx, {x, y, gap, alpha, fs})                 «← нос вниз / нос вверх →» по бокам индикатора
//   drawSpinArrow(ctx, cx, cy, r, dir, color, lw)            дуговая стрелка вращения, dir 1 = по часовой
export { drawTutorialSign, drawLandingGauge, drawAirHint, drawSpinArrow, RISK_COLOR } from './tutorial.js';
