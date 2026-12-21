# FlowForge

[![CI](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml)

Платформа визуальной автоматизации бизнес-процессов на **Next.js, TypeScript и Supabase**. Процесс собирается из блоков, запускается в фоне, а журнал показывает, какие данные прошли через каждый шаг.

> **Статус:** готов этап 1 из 8 — основа, авторизация, изоляция данных и кабинет. Ход работы — в [PROGRESS.md](./PROGRESS.md).

| Вход                                  | Кабинет, тёмная тема                              | Настройки                                     |
| ------------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| ![Вход](./docs/screenshots/login.png) | ![Кабинет](./docs/screenshots/dashboard-dark.png) | ![Настройки](./docs/screenshots/settings.png) |

## Что можно будет собрать

Магазин получает заявки с сайта. FlowForge проверяет сумму заказа, отправляет крупные заявки менеджеру и сохраняет результат обработки в журнале.

```mermaid
flowchart LR
    A[Заявка с сайта] --> B[Выбрать поля]
    B --> C{От 100 000 ₸?}
    C -->|Да| D[Уведомить в Telegram]
    C -->|Нет| E[Записать в журнал]
```

Для локальной демонстрации предусмотрен режим с тестовыми данными и имитацией отправки. Платные API и облачный сервер не требуются.

## Быстрый старт

Нужны Node.js 24, pnpm 10 и Docker Desktop.

```bash
pnpm install --frozen-lockfile
pnpm setup:local      # Docker, Supabase, миграции, проверка сервисов, .env.local
pnpm owner:init       # интерактивно: email и пароль владельца установки
pnpm dev              # http://localhost:3300
```

Открытой регистрации нет: первого и единственного владельца установки создаёт `pnpm owner:init`. После входа FlowForge попросит указать имя и часовой пояс.

### Команды

| Команда                     | Что делает                                                                    |
| --------------------------- | ----------------------------------------------------------------------------- |
| `pnpm setup:local`          | Запускает Supabase, применяет миграции, проверяет Auth, Data API и расширения |
| `pnpm owner:init`           | Создаёт владельца установки; повтор безопасен                                 |
| `pnpm owner:reset-password` | Локально задаёт новый пароль учётной записи                                   |
| `pnpm dev`                  | Next.js на порту 3300                                                         |
| `pnpm check`                | Формат, ESLint, строгие типы и модульные тесты                                |
| `pnpm db:test`              | pgTAP-тесты миграций и RLS                                                    |
| `pnpm test:e2e`             | Браузерные сценарии Playwright (только локальный Supabase)                    |
| `pnpm db:types`             | Типы TypeScript из схемы БД                                                   |
| `pnpm build`                | Сборка веб-приложения                                                         |
| `pnpm stop:local`           | Остановка Supabase с сохранением данных                                       |

Локальные сервисы: API `http://127.0.0.1:55321`, Studio `http://127.0.0.1:55323`. Порты вынесены из стандартного диапазона, чтобы не конфликтовать с другими проектами Supabase.

## Архитектура

```mermaid
flowchart TD
    UI[Next.js 16 · React · shadcn/ui] -->|сессия| AUTH[Supabase Auth]
    UI -->|чтение с RLS| DATA[Data API]
    UI -->|команды| RPC[Функции PostgreSQL]
    DATA --> DB[(PostgreSQL)]
    RPC --> DB
```

- **Изменения данных — только через функции БД.** Клиент читает таблицы через RLS, а каждая команда проверяет сессию, членство и роль на сервере.
- **Служебные данные** хранятся в схеме `private`, она не опубликована в Data API.
- **Общие контракты** (`packages/contracts`) — Zod-схемы и типы БД для браузера, сервера и будущих Edge Functions.

Решения и их причины описаны в [docs/decisions.md](./docs/decisions.md). Следующие этапы добавят Edge Functions, Queues, Cron, Vault и Realtime по [архитектуре из ТЗ](./FlowForge-TZ.md#architecture).

```text
apps/web/              Next.js: страницы, компоненты, Server Actions
packages/contracts/    Zod-схемы команд, коды ошибок, типы БД
supabase/migrations/   DDL, RLS и функции команд
supabase/tests/        pgTAP-тесты БД и политик доступа
tests/e2e/             Playwright
scripts/               setup:local, owner:init, генерация типов
docs/                  Архитектурные решения
```

## Качество

- 33 pgTAP-теста: изоляция пространств, запрет прямых изменений, роли, единственный владелец.
- 40 модульных тестов Vitest и 4 браузерных сценария Playwright.
- GitHub Actions на каждый push: формат, линтер, типы, тесты, сборка, миграции с чистой схемы, pgTAP и E2E.

## Документация

[Полное техническое задание](./FlowForge-TZ.md) · [Прогресс по этапам](./PROGRESS.md) · [Архитектурные решения](./docs/decisions.md) · [Приёмка MVP](./FlowForge-TZ.md#acceptance) · [Пример схемы в JSON](./examples/lead-routing.json) · [Локальная конфигурация Supabase](./supabase/README.md)
