# Supabase для FlowForge

Здесь хранятся [локальная конфигурация](./config.jsonc), [миграции](./migrations) и [тесты БД](./tests/database).

- Открытая регистрация, анонимный вход и автоматическая выдача прав на новые таблицы отключены.
- Каждая таблица получает права и политики RLS явно в своей миграции.
- Порты локального стека: API 55321, БД 55322, Studio 55323, Mailpit 55324.

## Команды

Supabase CLI закреплён в `devDependencies` (3.7.0) и вызывается через pnpm:

```bash
pnpm setup:local                    # запуск стека и применение миграций
pnpm exec supabase migration new имя  # новая миграция
pnpm exec supabase migration up     # применить новые миграции без сброса данных
pnpm db:test                        # pgTAP-тесты
pnpm db:types                       # типы TypeScript из схемы
```

`supabase db reset` удаляет локальные данные — используйте его только в тестовой среде.

Привязка к облачному проекту настраивается отдельно для каждого разработчика (`supabase link`). Содержимое `.temp/`, файлы окружения и ключи подписи остаются на компьютере владельца. Подробности — в [руководстве по локальной разработке](https://supabase.com/docs/guides/local-development).

## Edge Functions

| Функция  | Доступ                                            | Назначение                                         |
| -------- | ------------------------------------------------- | -------------------------------------------------- |
| `api`    | JWT пользователя, проверка через `getClaims`      | Создание, публикация, включение и запуск процессов |
| `runner` | Внутренний ключ `X-FlowForge-Runner-Key` из Vault | Исполнение шагов из очереди `workflow_steps`       |

`verify_jwt` для обеих функций выключен в `config.jsonc`: каждая проверяет доступ сама. Локально функции обслуживает `supabase start`, изменения подхватываются без перезапуска.

После первого запуска стека и после ротации ключа выполните:

```bash
pnpm runner:configure --local   # локальный стек
pnpm runner:configure           # проект из .env.local (облако)
pnpm functions:check            # deno check для всех функций
```

Развёртывание в облаке: `pnpm exec supabase functions deploy api runner`, затем `pnpm runner:configure`.
