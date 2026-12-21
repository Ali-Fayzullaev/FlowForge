# FlowForge

Визуальный редактор автоматизаций на **Next.js, TypeScript и Supabase**. Проект начинается с технического задания. Приложение пока не реализовано.

## Что можно будет собрать

Магазин получает заявки с сайта. FlowForge проверяет сумму заказа, отправляет крупные заявки менеджеру и сохраняет результат обработки в журнале.

```mermaid
flowchart LR
    A[Заявка с сайта] --> B[Выбрать поля]
    B --> C{От 100 000 ₸?}
    C -->|Да| D[Уведомить в Telegram]
    C -->|Нет| E[Записать в журнал]
```

Для локальной демонстрации планируется режим с тестовыми данными и имитацией отправки. Платные API и облачный сервер не потребуются.

## Технологии

- Next.js, React Flow и Zustand для редактора.
- Supabase Auth, PostgreSQL и RLS для аккаунтов и изоляции данных.
- Supabase Edge Functions, Queues и Cron для фоновых запусков.
- Supabase Realtime для обновлений журнала.

## Документация

[Локальная конфигурация Supabase](./supabase/README.md)

[Пример схемы обработки заявки в JSON](./examples/lead-routing.json) · [Правила работы с GitHub](./FlowForge-TZ.md#plan)

[Полное техническое задание](./FlowForge-TZ.md) · [Архитектура](./FlowForge-TZ.md#architecture) · [Приёмка MVP](./FlowForge-TZ.md#acceptance) · [Этапы разработки](./FlowForge-TZ.md#plan)
