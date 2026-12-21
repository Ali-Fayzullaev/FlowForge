# FlowForge

[![CI](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ali-Fayzullaev/FlowForge/actions/workflows/ci.yml)

Платформа визуальной автоматизации бизнес-процессов на **Next.js, TypeScript и Supabase**. Процесс собирается из блоков, запускается в фоне, а журнал показывает, какие данные прошли через каждый шаг.

> **Статус:** готовы этапы 1–2 из 8 — основа, авторизация и первый сквозной запуск: очередь, исполнитель в Edge Functions и журнал шагов. Ход работы — в [PROGRESS.md](./PROGRESS.md).

| Процесс и ручной запуск                     | Запуск: шаги, журнал и данные                     |
| ------------------------------------------- | ------------------------------------------------- |
| ![Процесс](./docs/screenshots/workflow.png) | ![Запуск](./docs/screenshots/execution.png)       |
| **Вход**                                    | **Кабинет, тёмная тема**                          |
| ![Вход](./docs/screenshots/login.png)       | ![Кабинет](./docs/screenshots/dashboard-dark.png) |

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
| `pnpm runner:configure`     | Записывает адрес runner и новый внутренний ключ в Vault (`--local` для стека) |
| `pnpm dev`                  | Next.js на порту 3300                                                         |
| `pnpm check`                | Формат, ESLint, строгие типы, модульные тесты и `deno check` функций          |
| `pnpm functions:check`      | Проверка типов Edge Functions в Deno                                          |
| `pnpm db:test`              | pgTAP-тесты миграций и RLS                                                    |
| `pnpm test:e2e`             | Браузерные сценарии Playwright (только локальный Supabase)                    |
| `pnpm db:types`             | Типы TypeScript из схемы БД                                                   |
| `pnpm build`                | Сборка веб-приложения                                                         |
| `pnpm stop:local`           | Остановка Supabase с сохранением данных                                       |

Локальные сервисы: API `http://127.0.0.1:55321`, Studio `http://127.0.0.1:55323`. Порты вынесены из стандартного диапазона, чтобы не конфликтовать с другими проектами Supabase.

## Архитектура

```mermaid
flowchart TD
    UI[Next.js 16 · Server Actions] -->|чтение с RLS| DATA[Data API]
    UI -->|команды с JWT| API[Edge Function api]
    API -->|проверка схемы движком| ENGINE[packages/engine]
    API -->|api_* от service_role| DB[(PostgreSQL)]
    DB -->|pgmq workflow_steps| Q[Очередь шагов]
    DB -->|pg_net после фиксации,<br/>Cron каждые 5 с| RUNNER[Edge Function runner]
    RUNNER -->|claim / finish с арендой| DB
    RUNNER --> ENGINE
    DATA --> DB
```

- **Изменения данных — только через функции БД.** Клиент читает таблицы через RLS. Команды идут через Edge Function `api`: она проверяет JWT и схему общим движком, а функция PostgreSQL под блокировкой проверяет роль пользователя и ревизию.
- **Запуск переживает закрытую вкладку.** Запуск, его рабочее состояние и сообщение в очереди создаются одной транзакцией. Runner забирает шаги партиями, фиксирует начало попытки до выполнения и завершает шаг по маркеру аренды. Опоздавший обработчик не может перезаписать результат.
- **Один движок для браузера и сервера.** `packages/engine` и `packages/node-catalog` подключаются в Next.js и в Deno без сборки — через карту импортов `deno.json`.
- **Служебные данные** — рабочее состояние, промежуточные результаты, ключи идемпотентности — хранятся в схеме `private`, она не опубликована в Data API. Ключ вызова runner лежит в Vault.

Решения и их причины описаны в [docs/decisions.md](./docs/decisions.md).

```text
apps/web/                 Next.js: страницы, компоненты, Server Actions
packages/contracts/       Zod-схемы графа и команд, коды ошибок, типы БД
packages/node-catalog/    Описания блоков: порты, настройки, примеры
packages/engine/          Выражения, проверка схемы, выполнение блоков
supabase/functions/       Edge Functions api и runner (Deno)
supabase/migrations/      DDL, RLS, очередь, Cron и функции команд
supabase/tests/           pgTAP-тесты БД и политик доступа
tests/e2e/                Playwright
scripts/                  setup:local, owner:init, runner:configure, генерация типов
docs/                     Архитектурные решения и скриншоты
```

## Качество

- 77 pgTAP-тестов: изоляция пространств, роли, неизменяемые версии, идемпотентность, лимит запусков, аренда шагов, устаревшие сообщения очереди и восстановление после потери обработчика.
- 86 модульных тестов Vitest: выражения, проверка схемы, блоки, контракты и форматирование.
- 9 браузерных сценариев Playwright, включая запуск, который завершается после закрытия вкладки.
- GitHub Actions на каждый push: формат, линтер, типы, `deno check` функций, тесты, сборка, миграции с чистой схемы, pgTAP и E2E с настоящими Edge Functions.

## Документация

[Полное техническое задание](./FlowForge-TZ.md) · [Прогресс по этапам](./PROGRESS.md) · [Архитектурные решения](./docs/decisions.md) · [Приёмка MVP](./FlowForge-TZ.md#acceptance) · [Пример схемы в JSON](./examples/lead-routing.json) · [Локальная конфигурация Supabase](./supabase/README.md)
