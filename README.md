# FlowForge

[![CI](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml) [![Релиз](https://img.shields.io/github/v/release/Ali-Fayzullaev/FlowForge?label=%D1%80%D0%B5%D0%BB%D0%B8%D0%B7)](https://github.com/Ali-Fayzullaev/FlowForge/releases) [![MIT](https://img.shields.io/github/license/Ali-Fayzullaev/FlowForge)](./LICENSE)

**FlowForge автоматизирует повторяющуюся работу без кода.** Вы собираете процесс из блоков на экране, а система сама выполняет его и показывает, что произошло на каждом шаге. По идее похоже на n8n, Zapier и Make.

**[▶ Видео, 2 минуты](./docs/demo-ru.mp4)** · **[Сайт](https://flowforge-nine-murex.vercel.app)** (вход только для владельца) · **[Релиз](https://github.com/Ali-Fayzullaev/FlowForge/releases)**

![Редактор: заявка прошла по ветке «Да»](./docs/screenshots/editor.png)

## Для чего

Магазин получает заявки с сайта, и менеджер вручную решает, какая из них срочная. FlowForge делает это сам:

```mermaid
flowchart LR
    A[Заявка с сайта] --> B[Выбрать поля]
    B --> C{От 100 000 ₸?}
    C -->|Да| D[Сообщить в Telegram]
    C -->|Нет| E[Записать в журнал]
```

Так же можно отбирать заказы по городу, запускать задачи по расписанию или передавать данные в другой сервис.

## Как это работает

1. **Соберите** процесс: перетащите блоки и соедините их.
2. **Проверьте** его на примере. Пройденный путь подсветится на схеме.
3. **Опубликуйте и включите.** Процесс запустится вручную, по расписанию или по событию с сайта (webhook).
4. **Смотрите журнал:** что пришло, что получилось и на каком шаге ошибка.

Вкладку можно закрыть: процессы выполняются на сервере.

| Блоки    |                                           |
| -------- | ----------------------------------------- |
| Запуск   | Вручную, Webhook, Расписание              |
| Логика   | Условие, Фильтр, Задержка, Преобразование |
| Действия | HTTP-запрос, Telegram, Журнал             |

## Как выглядит

| Обзор                                       | Журнал запусков                                    |
| ------------------------------------------- | -------------------------------------------------- |
| ![Обзор](./docs/screenshots/dashboard.png)  | ![Журнал](./docs/screenshots/history.png)          |
| **Один запуск по шагам**                    | **Тёмная тема**                                    |
| ![Запуск](./docs/screenshots/execution.png) | ![Тёмная тема](./docs/screenshots/editor-dark.png) |

## Что внутри

**Next.js 16 · React 19 · TypeScript · Tailwind CSS · React Flow · Supabase (PostgreSQL, Auth, Realtime, Edge Functions)**

```mermaid
flowchart LR
    UI[Сайт на Next.js] -->|команды| API[Функция api]
    HOOK[Событие с сайта] --> WH[Функция hook]
    API --> DB[(PostgreSQL)]
    WH --> DB
    DB -->|очередь шагов| RUN[Функция runner]
    RUN -->|результат| DB
    DB -->|обновления| UI
```

- **Без дублей.** 20 одинаковых событий, пришедших одновременно, создают один запуск.
- **Переживает сбои.** Если обработчик упал, безопасный шаг продолжится. Отправка с неизвестным итогом не повторяется вслепую.
- **Безопасность.** Доступ к данным ограничен на уровне базы (RLS), токены хранятся в Supabase Vault.
- **Проверено.** 135 модульных тестов, 134 теста базы и 26 сценариев в браузере. [Отчёт приёмки](./docs/acceptance-v0.1.0.md).
- **Пока не проверено.** Отправка в настоящие Telegram и GitHub: в тестах вместо них работает локальный приёмник.

## Запустить у себя

Нужны Node.js 24, pnpm 10 и Docker Desktop. Всё бесплатно.

```bash
git clone https://github.com/Ali-Fayzullaev/FlowForge.git
cd FlowForge
pnpm install --frozen-lockfile
pnpm setup:local   # база, миграции и настройки
pnpm owner:init    # ваши почта и пароль
pnpm demo:seed     # шесть готовых примеров
pnpm dev           # http://localhost:3300
```

Затем откройте **«Процессы» → «Обработка заявки» → «Тест»**. Открытой регистрации нет: у каждой установки один владелец.

## Документация

[Руководство и команды](./docs/guide.md) · [Архитектурные решения](./docs/decisions.md) · [Обслуживание](./docs/operations.md) · [OpenAPI](./docs/openapi.json) · [Техническое задание](./FlowForge-TZ.md) · [Ход разработки](./PROGRESS.md)

Лицензия [MIT](./LICENSE). Голос в видео синтезирован с помощью [Piper](https://huggingface.co/rhasspy/piper-voices/blob/main/ru/ru_RU/denis/medium/MODEL_CARD).
