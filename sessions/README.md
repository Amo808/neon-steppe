# Экспорт сессий Claude Code

Копии JSONL-журналов сессий, в которых делалось тестовое: главная сессия, её субагенты и агенты workflow, сессии агентов конвейера (`claude -p`).
Формат: одна JSON-запись на строку (`type`: user, assistant, system и служебные), `timestamp` в UTC, `sessionId`, у ответов `message.model`.
Пути повторяют `~/.claude/projects/<проект>/...`. Субагенты лежат в `<sessionId>/subagents/`, рядом `.meta.json` с типом, описанием и моделью.

Чистка: e-mail заменены на `[удалено: e-mail]`; строки вида `sk-...`, `Bearer <токен>` и hex-строки от 40 символов заменены на `[удалено: секрет]`. Под последнее правило попадают и безобидные хэши.
Ещё убраны: имена автора и третьих лиц, город, телефон, работодатель (`[удалено: имя]` и т. п.), названия других проектов автора под NDA (`[удалено: NDA]`, `[удалено: другой проект]`), служебные блоки окружения с памятью и почтой автора. У записей с сырыми запросами к API (`api-request*`) и у вложений со списками скиллов, MCP, инструкциями и памятью других проектов содержимое заменено пометкой, тип записи, время и uuid сохранены. В путях имя пользователя Windows заменено на `[удалено-имя]`.
Сессии, не относящиеся к тестовому (другие проекты, сессия-куратор), не включены. Читаемая выжимка запросов: `PROMPTS.md` в корне.

| Файл | Вид | Строк | Замен |
|---|---|---|---|
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875.jsonl` | main | 5464 | 9613 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-1-game/87670526-103f-4a8c-84c6-8eeec03fd65e.jsonl` | pipeline | 148 | 180 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-1-game/d35cdf35-3f8d-42c7-96c6-8722e9a27cd9.jsonl` | pipeline | 96 | 107 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-2-game/109023ae-deeb-4875-bd45-62295dc53a71.jsonl` | pipeline | 66 | 61 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-2-game/95241561-e143-4b07-bcbf-fb615090b4d8.jsonl` | pipeline | 266 | 327 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-3-game/532c15c5-d911-4896-b3dd-a14e41260301.jsonl` | pipeline | 67 | 62 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-3-game/b0fd976c-446a-4442-bd1d-6ec1753d58d1.jsonl` | pipeline | 331 | 444 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-4-game/77194473-b6ed-4433-b265-19d1ec5fd65a.jsonl` | pipeline | 72 | 75 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-4-game/9a8fc4e8-d530-4b86-a12b-2702b68ece86.jsonl` | pipeline | 115 | 135 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-5-game/2990a063-79be-4d1b-99a3-7151e524cf2c.jsonl` | pipeline | 210 | 279 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-5-game/bba1e3ae-fcf0-4598-a858-810550ff3a09.jsonl` | pipeline | 68 | 60 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-6-game/53dc07ed-4ec2-436b-82f6-773f758ea9c7.jsonl` | pipeline | 59 | 47 |
| `C--Users-[удалено-имя]-andrew-resume-2026-drafts-dreams-test--pipeline-runs-6-game/c7002780-8c61-4e4b-8bc9-2d040fc85564.jsonl` | pipeline | 79 | 76 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a0eeb4bdf12725bc4.jsonl` | subagent | 321 | 467 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a1cefc8fd27845297.jsonl` | subagent | 67 | 109 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a23615f166e608191.jsonl` | subagent | 732 | 980 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a4208adc3ade37af7.jsonl` | subagent | 139 | 191 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a4878db6d0ae0989a.jsonl` | subagent | 138 | 193 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a57e9aba2e832239a.jsonl` | subagent | 33 | 33 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a5b6f693525d5b0ca.jsonl` | subagent | 859 | 1190 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a5b7ca14556fe373f.jsonl` | subagent | 312 | 392 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a5c40d4705aeba6bb.jsonl` | subagent | 96 | 143 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a5c4e14e165b39038.jsonl` | subagent | 668 | 922 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a604772a4c4b7bb47.jsonl` | subagent | 175 | 429 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a74cbb3258caa2b34.jsonl` | subagent | 372 | 505 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a8922f669055c0ce6.jsonl` | subagent | 65 | 90 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a8abbcd703d4ef502.jsonl` | subagent | 376 | 611 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-a8bca16bffc1c0d92.jsonl` | subagent | 163 | 231 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-aa5bff68b2701533e.jsonl` | subagent | 277 | 401 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-abb1df1275abe2bda.jsonl` | subagent | 91 | 471 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-ac2993044c2515ac6.jsonl` | subagent | 202 | 291 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-acceee131185b7b64.jsonl` | subagent | 319 | 459 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-ad1872967bf066a1c.jsonl` | subagent | 54 | 54 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-ad61ba3cfe0257e29.jsonl` | subagent | 148 | 188 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-aeb42e952e56b0f6b.jsonl` | subagent | 639 | 887 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-af583054cf82c9ae4.jsonl` | subagent | 173 | 257 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/agent-afb74bc9a1e192a5f.jsonl` | subagent | 526 | 753 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-a0b1089102d823f31.jsonl` | subagent | 93 | 104 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-a271d61b3e1f78d72.jsonl` | subagent | 20 | 20 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-a523bb465a63943b9.jsonl` | subagent | 114 | 114 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-a95b122ad1bdebf5d.jsonl` | subagent | 77 | 88 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-ababdeb32b2da4ba5.jsonl` | subagent | 93 | 100 |
| `C--Users-[удалено-имя]-andrew/629a93ff-f802-404d-ac2d-72aeaf628875/subagents/workflows/wf_520ceb86-d3a/agent-acc1ec8fe7fa2d547.jsonl` | subagent | 58 | 64 |
