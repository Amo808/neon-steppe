# Трекер: спецификация

## Сервер

`server/app.mjs` экспортирует `createApp({ dbPath, gameDir, pipelineDir })`:
- `createApp` синхронная (`DatabaseSync` из `node:sqlite`).
- `dbPath`: путь к SQLite или `':memory:'`. По умолчанию `data/tracker.db`.
- `gameDir`: живая папка игры, по умолчанию `<root>/game`.
- `pipelineDir`: по умолчанию `<root>/.pipeline`.
- Возвращает `{ app, db, seed }`. `seed = { agentToken }`: токен агента открытым текстом (при каждом вызове `createApp` на пустой базе создаётся заново; на существующей базе читается из `dirname(dbPath)/agent-token.txt`; если база есть, а файла нет, создаётся новый токен и хеш в базе перезаписывается; для `:memory:` файл не пишется).
- `createApp` создаёт таблицы и, если пользователей нет, заводит: `admin/admin123` (role admin, name «Админ»), `member/member123` (role member, name «Участник»), `agent` (role agent, name «Агент», без пароля, вход только по токену).

`server/index.mjs`: `createApp()` и `listen(process.env.PORT || 3000)`. Статика: `/` из `tracker/public`, `/game` из `gameDir`. Тело запросов JSON.

## База

```sql
users(id INTEGER PK, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass_hash TEXT,
      role TEXT NOT NULL CHECK(role IN ('member','admin','agent')), active INTEGER NOT NULL DEFAULT 1, created_at TEXT)
sessions(token TEXT PK, user_id INTEGER, created_at TEXT)
api_tokens(token_hash TEXT PK, user_id INTEGER)
tasks(id INTEGER PK, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
      position INTEGER NOT NULL, assignee_id INTEGER NULL, due_date TEXT NULL, archived INTEGER NOT NULL DEFAULT 0,
      agent_task INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT)
comments(id INTEGER PK, task_id INTEGER, author_id INTEGER, body TEXT NOT NULL, created_at TEXT)
runs(id INTEGER PK, task_id INTEGER, status TEXT NOT NULL, workdir TEXT, changed_files TEXT, summary TEXT,
     checks_passed INTEGER, checks_output TEXT, model TEXT, cost_usd REAL, turns INTEGER, started_at TEXT, finished_at TEXT)
```
Пароли: `crypto.scryptSync` с солью. Токены сессий и агента: `crypto.randomBytes(32).toString('hex')`, токен агента в базе хранится как sha256.

## Авторизация

- Люди: cookie `sid` (HttpOnly, SameSite=Lax) после `POST /api/auth/login`.
- Агент: заголовок `Authorization: Bearer <token>`.
- Неактивный пользователь (`active = 0`) не входит и его сессии недействительны.

## Формат ошибок

`{ "error": "<code>", ... }`: 400 `validation` (+ `details`), 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict` (+ `reason`).

## Объекты

```
User    { id, login, name, role, active }
Task    { id, title, description, status, position, assigneeId, dueDate, archived, agentTask,
          createdBy, createdAt, updatedAt, commentsCount, run }      // run: последний Run или null
Comment { id, taskId, authorId, authorName, body, createdAt }
Run     { id, taskId, status, workdir, changedFiles, summary, checksPassed, checksOutput, model, costUsd, turns, startedAt, finishedAt }
```
`dueDate`: строка `YYYY-MM-DD` или null. `archived`, `agentTask`, `active`, `checksPassed`: boolean. `changedFiles`: массив `{ path, status }`, status из `added | modified | deleted`, пути относительно папки игры с `/`. Run.status: `running | awaiting_review | approved | rejected | failed`.

## API

Все маршруты, кроме login, требуют авторизации (иначе 401).

### Авторизация
| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| POST | `/api/auth/login` | `{login, password}` | 200 `{user}` + cookie; 401 при неверных данных или неактивном |
| POST | `/api/auth/logout` | | 200 `{ok:true}` |
| GET | `/api/auth/me` | | 200 `{user}` |

### Пользователи
| Метод | Путь | Кто | Тело | Ответ |
|---|---|---|---|---|
| GET | `/api/users` | любой | | 200 `{users}` |
| POST | `/api/users` | admin | `{login, name, password, role}` | 201 `{user}`; 400 при пустых полях, пароле короче 6, роли не из `member|admin`; 409 `login_taken` |
| PATCH | `/api/users/:id` | admin | `{name?, role?, active?, password?}` | 200 `{user}`; 400 `validation`, если админ меняет себе роль или отключает себя |

### Задачи
Агент (role agent) может только читать задачи и комментарии, писать комментарии и вызывать `claim` и `submit`. На остальные изменяющие маршруты задач и пользователей агент получает 403.

| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| GET | `/api/tasks?archived=0\|1` | | 200 `{tasks}`; по умолчанию `archived=0`; порядок: status, position |
| POST | `/api/tasks` | `{title, description?, status?, assigneeId?, dueDate?, agentTask?}` | 201 `{task}`; status по умолчанию `backlog`, задача встаёт в конец колонки; 400 при пустом title, неизвестном status, несуществующем assigneeId, кривой dueDate |
| GET | `/api/tasks/:id` | | 200 `{task, comments, runs}` |
| PATCH | `/api/tasks/:id` | `{title?, description?, assigneeId?, dueDate?, agentTask?}` | 200 `{task}`; null в assigneeId и dueDate очищает поле |
| POST | `/api/tasks/:id/move` | `{status, position?}` | 200 `{task}`; position по умолчанию в конец; позиции колонок перенумеровываются 0..n-1 |
| POST | `/api/tasks/:id/archive` | | 200 `{task}` |
| POST | `/api/tasks/:id/unarchive` | | 200 `{task}` |
| GET | `/api/tasks/:id/comments` | | 200 `{comments}` по возрастанию времени |
| POST | `/api/tasks/:id/comments` | `{body}` | 201 `{comment}`; 400 при пустом body |

Правила `move`:
- архивную задачу двигать нельзя: 409 `archived`;
- задачу с `agentTask = true` в статусе `review` двигать нельзя никому: 409 `review_gate`;
- задачу с `agentTask = true` нельзя двигать в `done` напрямую: 409 `review_gate`;
- неизвестный `status`: 400 `validation`; `position` зажимается в 0..n.

Архивная задача выходит из нумерации своей колонки. `unarchive` ставит её в конец колонки её статуса.

### Конвейер (подробности в `spec/pipeline.md`)
| Метод | Путь | Кто | Тело | Ответ |
|---|---|---|---|---|
| POST | `/api/tasks/:id/claim` | agent | | 200 `{task, run}`; 409 `not_claimable`, если не (`todo` и `agentTask` и не архив) |
| POST | `/api/runs/:id/submit` | agent | `{summary, checks:{passed, output}, model?, costUsd?, turns?}` | 200 `{task, run}`; 409 `not_running`, если run не `running` |
| POST | `/api/tasks/:id/approve` | admin | | 200 `{task, run}`; 409 `no_run_to_review`; 409 `workdir_changed` (+ `files`); 409 `base_changed` (+ `files`) |
| POST | `/api/tasks/:id/reject` | admin | `{reason}` | 200 `{task, run}`; 400 при пустом reason; 409 `no_run_to_review` |
| GET | `/api/runs/:id/diff` | любой | | 200 `{files:[{path, status, before, after}]}`; before и after: текст файла или null. `before` берётся из `backups/<runId>/`, если run `approved`, иначе из `gameDir`; для `added` null |

Участник и агент на `approve` и `reject` получают 403.

## Интерфейс (`tracker/public`)

Одна страница на чистом JS, тёмная тема (фон `#08090a`, акцент `#e4f222`), русский язык, работает с телефона.

1. **Вход:** логин, пароль, ошибка под формой.
2. **Доска:** пять колонок, карточки перетаскиваются мышью (HTML5 drag and drop) между колонками и внутри. На карточке: заголовок, исполнитель, срок (просроченный красным), число комментариев, метка «агент» и статус прогона. Кнопка «Новая задача».
3. **Карточка задачи (модальное окно):** заголовок, описание, исполнитель (список пользователей), срок, флажок «Задача для агента», список «Переместить в» (запасной способ для телефона), кнопка «В архив», комментарии с формой.
   - Для агентской задачи: блок прогонов (статус, изменённые файлы, результат проверок, стоимость). В статусе `review` админ видит кнопки «Принять» и «Вернуть» (с полем причины) и просмотр изменений по файлам (до и после). Участник кнопок не видит.
4. **Архив:** переключатель «Архив» показывает архивные задачи списком с кнопкой «Вернуть из архива».
5. **Админка** (вкладка видна только админу): таблица пользователей, создание, смена роли, отключение, сброс пароля.
6. Шапка: имя и роль пользователя, ссылка «Игра» (`/game/`), «Выйти». Доска обновляется опросом раз в 5 секунд.

## Критерии приёмки

- T1. Все тесты `tests/contract/tracker-api.test.mjs` и `tests/contract/pipeline-api.test.mjs` зелёные.
- T2. В браузере: вход admin, создать задачу с описанием, исполнителем и сроком, перетащить в другую колонку, добавить комментарий, отправить в архив, вернуть.
- T3. В браузере: вход member, вкладки админки нет, `POST /api/users` даёт 403.
- T4. Админ создаёт пользователя, меняет ему роль, отключает; отключённый не входит.
- T5. Ширина 375 px: доска прокручивается по горизонтали, задачу можно создать и переместить через список.
