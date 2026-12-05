// Все числа игры: физика, трасса, цены. Без DOM и без случайности (только зерно).

export const DT = 1 / 60;
export const SEED = 20261205;

// Трасса
export const FINISH_X = 1500;
export const START_X = 10;
export const TRACK_FLAT_START = 40; // ровный участок в начале, м
export const TRACK_WAVES = [
  // amp (м), частота (рад/м), фаза
  { amp: 3.0, freq: 0.031, phase: 0.0 },
  { amp: 1.4, freq: 0.083, phase: 1.0 },
  { amp: 0.45, freq: 0.21, phase: 2.0 },
];
export const TRACK_AMP_GROWTH = 1.6; // к финишу амплитуда умножается на 1 + growth

// Трамплины: подъём длиной len до высоты h, затем короткий спуск drop
export const RAMPS = [
  { x: 140, len: 18, h: 1.4, drop: 4 },   // учебный: пологий, перед ним знак «Держи нос ровно»
  { x: 420, len: 14, h: 2.2, drop: 3 },
  { x: 760, len: 16, h: 2.5, drop: 3 },
  { x: 1120, len: 16, h: 2.5, drop: 3 },
];

// Расщелины: провал глубиной depth на участке [x0, x1]
export const GAP_DEFS = [
  { x0: 255, x1: 271, depth: 1.5 },
  { x0: 595, x1: 613, depth: 1.8 },
  { x0: 935, x1: 955, depth: 2.1 },
  { x0: 1295, x1: 1317, depth: 2.4 },
];

// Препятствия: генерируются из зерна
export const OBSTACLE_COUNT = 16;
export const OBSTACLE_MIN_GAP = 45; // м между препятствиями
export const OBSTACLE_KINDS = ['crate', 'wreck'];

// Физика (planck.js, единицы: м, кг, с). Машина по образцу примера Car из Box2D testbed.
export const GRAVITY = 9.8;
export const VELOCITY_ITERATIONS = 8;
export const POSITION_ITERATIONS = 3;
export const SETTLE_STEPS = 45;          // шагов на «усадку» машины и груза до старта

export const GROUND_FRICTION = 0.9;
export const TERRAIN_STEP = 0.5;         // м между вершинами цепочки рельефа
export const CRATE_DENSITY = 4;          // ящик 0.7×0.7 м ≈ 2 кг, машина ≈ 5 кг
export const CRATE_BREAK_SPEED = 7;      // м/с: удар быстрее разбивает ящик в щепки
export const CRATE_BREAK_LOSS = 0.18;    // доля скорости, теряемая на разбитом ящике
export const CRATE_BREAK_LOSS_PER_WHEELS = 0.04;

// Корпус: точки силуэта в локальных координатах (x вперёд, y вверх), выпуклый многоугольник
export const CHASSIS_POLY = [
  [-1.8, -0.15], [1.75, -0.15], [1.95, 0.12], [1.55, 0.42], [-1.75, 0.42], [-1.9, 0.12],
];
export const CHASSIS_DENSITY = 1.0;
export const BALLAST = { x0: -0.7, x1: 1.5, y0: -0.15, y1: 0.0, density: 9 }; // двигатель и рама: низкий центр масс
export const DECK_Y = 0.42;              // уровень площадки груза
export const REAR_LIP = { x0: -1.85, x1: -1.72, h: 0.5 };      // задняя стойка багажника
// Кабина: твёрдая, задняя стенка держит груз спереди; касание кабиной земли = авария
export const CABIN = [[0.45, 0.42], [1.5, 0.42], [1.25, 1.2], [0.5, 1.25]];

export const WHEEL_R = 0.5;
export const WHEEL_DENSITY = 1.0;
export const WHEEL_BACK = { x: -1.2, y: -0.5 };
export const WHEEL_FRONT = { x: 1.25, y: -0.5 };
export const WHEEL_FRICTION = 0.85;
export const WHEEL_FRICTION_PER_WHEELS = 0.12;
export const SUSPENSION_HZ = 4.2;
export const SUSPENSION_DAMPING = 0.7;
export const SUSPENSION_DAMPING_PER_WHEELS = 0.06;

// Мотор: скорость колёс задаёт предел скорости, момент задаёт разгон
export const VMAX = 18;                  // м/с без улучшений (65 км/ч)
export const VMAX_PER_ENGINE = 6.5;      // engine 3: 37.5 м/с (135 км/ч)
export const MOTOR_TORQUE = 16;          // Н·м на колесо
export const MOTOR_TORQUE_PER_ENGINE = 4;
export const BRAKE_TORQUE = 40;
export const ROLL_TORQUE = 0.6;          // сопротивление качению без газа
export const DRAG = 0.0025;              // квадратичное сопротивление воздуха, 1/м
export const AIR_ROT_ACCEL = 3.5;        // рад/с²: старая модель вращения, больше не используется (см. AIR_SPIN_*)
export const AIR_ANG_DAMP = 2.0;         // 1/с: старая модель, не используется
// Вращение в воздухе: газ/тормоз задают целевую угловую скорость, корпус плавно к ней подходит
export const AIR_SPIN_TARGET = 1.2;      // рад/с (≈70°/с): целевая скорость вращения от газа (нос вверх) или тормоза (нос вниз)
export const AIR_SPIN_RESP = 2.0;        // 1/с: как быстро угловая скорость подходит к целевой (≈0.5 с)
export const AIR_SPIN_LIMIT = 2.6;       // рад/с: жёсткий предел вращения корпуса в воздухе
// Стабилизация без ввода: корпус сам выравнивается к уклону под машиной, по уровню wheels (0..3)
export const AIR_STAB = [0.8, 0.5, 0.25, 0];  // 1/с: добавка к цели = -AIR_STAB * отклонение от уклона
export const AIR_STAB_SPIN_MAX = 2.0;    // рад/с: предел скорости выравнивания
export const GROUND_REF_HALF = 3.5;      // м: уклон под машиной по точкам x ± это (шире колёсной базы, чтобы кромка трамплина не дёргала)
export const AIR_MIN_TIME = 0.08;        // с без касания, после которых работает наклон в воздухе

// Авария
export const FLIP_ANGLE = (100 * Math.PI) / 180;
export const FLIP_TIME = 1;
// Приземление: наклон корпуса относительно уклона под машиной (sim.landingAngle).
// Замер ботами (wheels 3, без стабилизации): нос вниз на -50° садится, с -62° кабина бьётся о землю;
// нос вверх садится на заднее колесо и при 67°, дальше машину опрокидывает назад (FLIP_ANGLE).
export const LAND_SAFE_DOWN = (30 * Math.PI) / 180;   // нос вниз: до этого спокойно на колёса
export const LAND_CRASH_DOWN = (55 * Math.PI) / 180;  // нос вниз: дальше авария кабиной
export const LAND_SAFE_UP = (40 * Math.PI) / 180;     // нос вверх: до этого спокойно
export const LAND_CRASH_UP = (75 * Math.PI) / 180;    // нос вверх: дальше опрокидывание назад

// Груз кочевья: предметы на крыше, координаты локальные (над площадкой)
export const CARGO_VALUE = 40;
export const CARGO_LOST_DISTANCE = 3;
export const CARGO = [
  { kind: 'kerege', shape: 'box', hw: 0.6, hh: 0.06, x: -1.1, y: 0.49, density: 0.9 },
  { kind: 'felt', shape: 'circle', r: 0.2, x: -1.42, y: 0.76, density: 0.7 },
  { kind: 'shanyrak', shape: 'circle', r: 0.3, x: -0.85, y: 0.86, density: 0.5 },
  { kind: 'felt', shape: 'circle', r: 0.2, x: -0.28, y: 0.63, density: 0.7 },
  { kind: 'canister', shape: 'box', hw: 0.17, hh: 0.17, x: 0.2, y: 0.6, density: 1.2 },
];
export const CARGO_FRICTION = [0.35, 0.45, 0.85, 1.1];       // по уровню straps
export const CARGO_NET_K = [34, 38, 62, 90];       // 1/с², жёсткость сетки по уровню straps
export const CARGO_NET_DAMP = [1, 1.6, 4.5, 8];     // 1/с, гасит скольжение относительно крыши
export const CARGO_NET_REACH = [0.45, 0.5, 0.65, 0.8]; // м: дальше предмет сорвался с сетки
export const CARGO_ANGULAR_DAMPING = [0.3, 1.5, 3, 5];

// Топливо
export const FUEL_BASE = 100;
export const FUEL_PER_TANK = 50;
export const FUEL_RATE = 3.4;      // ед/с на газу
export const OUT_OF_FUEL_STILL_SPEED = 0.1;
export const OUT_OF_FUEL_STILL_TIME = 1;
export const OUT_OF_FUEL_MAX_TIME = 10;

// Предметы на трассе: монеты и канистры. Расстановка из своего зерна, препятствия не сдвигаются.
export const ITEMS_SEED = 7702;
export const COIN_GROUP_SPAN = 80;       // м: на каждом отрезке такой длины одна группа монет
export const COIN_GROUP_MIN = 3;         // монет в группе
export const COIN_GROUP_MAX = 5;
export const COIN_SPACING = 2.5;         // м между монетами в группе
export const COIN_HEIGHT = 1.0;          // м над землёй (центр монеты)
export const CANISTER_COUNT = 2;       // канистр на всю трассу, по одной на равный отрезок
export const CANISTER_HEIGHT = 0.6;
export const ITEM_CLEARANCE = 6;         // м до трамплинов, расщелин и препятствий
export const CANISTER_AFTER_RAMP = 40;   // м после трамплина без канистр: там машина в полёте
export const PICKUP_RADIUS = 1.2;        // м от центра корпуса или колеса до предмета
export const CANISTER_FUEL_SHARE = 0.2;  // доля бака за канистру

// Пыльная буря на последних метрах: встречный ветер толкает корпус назад, пока машина едет вперёд.
// Сила = WIND_ACCEL * масса машины * сила бури (растёт от STORM_BASE у STORM_X до 1 у финиша) * порыв.
export const STORM_X = 1200;             // м: до этой точки ветра нет
export const STORM_BASE = 0.4;           // доля полной силы на входе в бурю
export const WIND_ACCEL = 2.2;           // м/с²: встречное ускорение в полную силу и в пик порыва
export const WIND_FULL_SPEED = 2;        // м/с: ниже этой скорости вперёд ветер слабеет до нуля (стоящую машину не катит)

// Награда
export const COIN_VALUE = 5;
export const FINISH_BONUS = 500;

// Цены улучшений
export const UPGRADE_COSTS = [100, 250, 500];

// Оформление
export const PALETTE = {
  sky: '#0b0714',
  sunsetTop: '#ff3d6e',
  sunsetBottom: '#ffb347',
  neonCyan: '#00f0ff',
  neonLime: '#e4f222',
  sand: '#3a2a1e',
};

// Аркан: машина цепляется верёвкой за точку над трассой (дрон над ямой или опора ЛЭП), висит маятником,
// газ и тормоз раскачивают, повторное нажатие отпускает. Верёвка тянет только корпус, как трос.
export const ARKAN_REACH = 17;           // м: дальше от центра корпуса зацепиться нельзя
export const ARKAN_BEHIND = 3;           // м: точка может быть чуть позади машины, но не дальше
export const ARKAN_MIN_LEN = 5;          // м: короче верёвка не становится
export const ARKAN_REEL = 8;              // м/с: после зацепа верёвка подтягивается, машина отрывается от земли
export const ARKAN_HANG = 4.5;           // м: до какой высоты над землёй под точкой подтягивает (низ размаха)
export const ARKAN_K = 45;               // 1/с²: жёсткость верёвки на единицу массы
export const ARKAN_DAMP = 10;            // 1/с: гашение рывка по верёвке
export const ARKAN_PUMP = 7;             // м/с²: раскачка газом и тормозом по касательной
export const ARKAN_LEVEL_K = 14;         // 1/с²: выравнивание корпуса на верёвке
export const ARKAN_LEVEL_D = 6;          // 1/с: гашение вращения на верёвке
export const ARKAN_MAX_TIME = 7;         // с: дольше не держит, отпускает сам
// Дроны висят над серединой каждой ямы, опоры стоят между ними; h: высота точки над землёй
export const ANCHOR_DRONE_H = 11;
export const ANCHOR_PYLON_H = 12;
export const ANCHOR_PYLONS = [205, 345, 520, 690, 860, 1040, 1215, 1410];
// Беркут: кружит над трассой, за него можно зацепиться арканом. Несёт машину вперёд EAGLE_TIME секунд
// на высоте EAGLE_LIFT_ALT над землёй, потом отпускает и улетает. Каждого можно поймать один раз за заезд.
export const EAGLES = [480, 1010, 1370];  // м: где кружит
export const EAGLE_ALT = 11;             // м над землёй, пока кружит
export const EAGLE_SPEED = 17;           // м/с вперёд с машиной
export const EAGLE_LIFT_ALT = 9;         // м над землёй, пока несёт
export const EAGLE_ROPE = 6;             // м: до какой длины подтягивает верёвку
export const EAGLE_TIME = 4.5;           // с: сколько несёт
export const EAGLE_KP = 6;               // 1/с²: подтяжка машины под беркута
export const EAGLE_KD = 4.5;             // 1/с: гашение раскачки под беркутом
