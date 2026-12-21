-- FlowForge · Этап 1 · Основа: установка, профили, пространства и членство.
--
-- Принципы (ТЗ, разделы 9 и 11):
--   * прикладные таблицы в public доступны только на чтение и только через RLS;
--   * изменения выполняются атомарными функциями, которые сами проверяют сессию и роль;
--   * служебные данные лежат в схеме private, которая не опубликована в Data API;
--   * анонимная роль не получает доступа ни к одной прикладной таблице.

-- ---------------------------------------------------------------------------
-- Схемы и базовые права
-- ---------------------------------------------------------------------------

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
-- Политики RLS вызывают вспомогательные функции из private от имени authenticated,
-- поэтому роли нужен USAGE на схему. Таблицы private при этом остаются без прав.
grant usage on schema private to authenticated, service_role;

-- Новые функции по умолчанию не должны быть доступны всем подряд.
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema private revoke execute on functions from public;

create type public.workspace_role as enum ('owner', 'admin', 'editor', 'viewer');

-- ---------------------------------------------------------------------------
-- Вспомогательные функции
-- ---------------------------------------------------------------------------

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Проверка IANA-зоны. Список зон берётся из самой PostgreSQL, поэтому сервер
-- и предпросмотр расписаний используют одинаковые правила.
create or replace function private.is_valid_timezone(p_timezone text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_timezone is not null
     and exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone);
$$;

-- Единое исключение с кодом приложения. Код попадает в SQLSTATE-сообщение,
-- клиент получает его в поле message и показывает понятный текст.
create or replace function private.raise_app_error(p_code text, p_message text, p_errcode text default 'P0001')
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = p_errcode,
    message = p_code,
    detail = p_message;
end;
$$;

-- ---------------------------------------------------------------------------
-- Установка: единственная строка с владельцем
-- ---------------------------------------------------------------------------

create table private.installation (
  singleton boolean primary key default true check (singleton),
  owner_user_id uuid not null unique references auth.users (id) on delete restrict,
  initialized_at timestamptz not null default now()
);

comment on table private.installation is
  'Единственная строка: владелец установки. PK-синглтон исключает второго владельца.';

-- ---------------------------------------------------------------------------
-- Профили
-- ---------------------------------------------------------------------------

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  timezone text,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Рабочие пространства и членство
-- ---------------------------------------------------------------------------

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  timezone text not null default 'UTC',
  retention_days integer not null default 7 check (retention_days in (1, 7, 30)),
  store_payloads boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger workspaces_touch_updated_at
  before update on public.workspaces
  for each row execute function private.touch_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.workspace_role not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index workspace_members_user_idx on public.workspace_members (user_id, workspace_id);

-- ---------------------------------------------------------------------------
-- Журнал административных действий (без содержимого запросов)
-- ---------------------------------------------------------------------------

create table private.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  object_type text not null,
  object_id text,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_created_idx on private.audit_log (created_at);
create index audit_log_workspace_idx on private.audit_log (workspace_id, created_at desc);

create or replace function private.audit(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_action text,
  p_object_type text,
  p_object_id text,
  p_summary jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.audit_log (workspace_id, actor_id, action, object_type, object_id, summary)
  values (p_workspace_id, p_actor_id, p_action, p_object_type, p_object_id, coalesce(p_summary, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Проверка членства для политик и команд
-- ---------------------------------------------------------------------------

-- SECURITY DEFINER позволяет читать членство без рекурсии политик RLS.
create or replace function private.is_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = p_workspace_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.member_role(p_workspace_id uuid)
returns public.workspace_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.workspace_members m
  where m.workspace_id = p_workspace_id
    and m.user_id = (select auth.uid());
$$;

-- Возвращает роль или бросает исключение: 401 без сессии, 404 без членства
-- (чужое пространство неотличимо от несуществующего), 403 при нехватке прав.
create or replace function private.require_role(
  p_workspace_id uuid,
  p_allowed public.workspace_role[]
)
returns public.workspace_role
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.workspace_role;
begin
  if (select auth.uid()) is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  v_role := private.member_role(p_workspace_id);

  if v_role is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;

  if not (v_role = any (p_allowed)) then
    perform private.raise_app_error('FORBIDDEN', 'Недостаточно прав в пространстве.', '42501');
  end if;

  return v_role;
end;
$$;

revoke all on function private.is_member(uuid) from public;
revoke all on function private.member_role(uuid) from public;
revoke all on function private.require_role(uuid, public.workspace_role[]) from public;
revoke all on function private.audit(uuid, uuid, text, text, text, jsonb) from public;
revoke all on function private.raise_app_error(text, text, text) from public;
revoke all on function private.is_valid_timezone(text) from public;
revoke all on function private.touch_updated_at() from public;

grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.member_role(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table private.installation enable row level security;
alter table private.audit_log enable row level security;

create policy "profiles: читать свой профиль"
  on public.profiles for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "workspaces: читать пространства, где состою"
  on public.workspaces for select
  to authenticated
  using ((select private.is_member(id)));

create policy "workspace_members: видеть участников своих пространств"
  on public.workspace_members for select
  to authenticated
  using ((select private.is_member(workspace_id)));

-- Клиент только читает. Все изменения — через функции ниже.
revoke all on public.profiles, public.workspaces, public.workspace_members from anon, authenticated;
grant select on public.profiles, public.workspaces, public.workspace_members to authenticated;
grant all on public.profiles, public.workspaces, public.workspace_members to service_role;
revoke all on all tables in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Команда: инициализация владельца установки (только service_role)
-- ---------------------------------------------------------------------------

-- Вызывается скриптом `pnpm owner:init` после создания пользователя через
-- Auth Admin API. Идемпотентна: повтор восстанавливает недостающие записи
-- для того же пользователя и не трогает уже существующие данные.
create or replace function public.admin_bootstrap_owner(
  p_user_id uuid,
  p_workspace_name text default 'Личное пространство'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_workspace_id uuid;
  v_created boolean := false;
begin
  if p_user_id is null then
    perform private.raise_app_error('VALIDATION_FAILED', 'Не указан пользователь.', '22023');
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    perform private.raise_app_error('NOT_FOUND', 'Пользователь Auth не найден.', 'P0002');
  end if;

  -- Блокировка таблицы установки сериализует конкурентные вызовы.
  lock table private.installation in exclusive mode;

  select owner_user_id into v_owner from private.installation;

  if v_owner is not null and v_owner <> p_user_id then
    perform private.raise_app_error(
      'INSTALLATION_ALREADY_OWNED',
      'У установки уже есть владелец. Второго владельца создать нельзя.',
      '23505'
    );
  end if;

  if v_owner is null then
    insert into private.installation (owner_user_id) values (p_user_id);
    v_created := true;
  end if;

  insert into public.profiles (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select m.workspace_id into v_workspace_id
  from public.workspace_members m
  where m.user_id = p_user_id and m.role = 'owner'
  order by m.created_at
  limit 1;

  if v_workspace_id is null then
    insert into public.workspaces (name)
    values (coalesce(nullif(btrim(p_workspace_name), ''), 'Личное пространство'))
    returning id into v_workspace_id;

    insert into public.workspace_members (workspace_id, user_id, role)
    values (v_workspace_id, p_user_id, 'owner');
  end if;

  perform private.audit(
    v_workspace_id, p_user_id,
    case when v_created then 'installation.initialized' else 'installation.repaired' end,
    'installation', p_user_id::text
  );

  return jsonb_build_object(
    'userId', p_user_id,
    'workspaceId', v_workspace_id,
    'created', v_created
  );
end;
$$;

revoke all on function public.admin_bootstrap_owner(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_bootstrap_owner(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Команда: контекст текущего пользователя
-- ---------------------------------------------------------------------------

-- Одна функция отдаёт всё, что нужно оболочке интерфейса после входа.
create or replace function public.get_session_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_result jsonb;
begin
  if v_uid is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  select jsonb_build_object(
    'userId', v_uid,
    'email', u.email,
    'displayName', p.display_name,
    'timezone', p.timezone,
    'onboarded', p.onboarded_at is not null,
    'workspace', (
      select jsonb_build_object(
        'id', w.id,
        'name', w.name,
        'timezone', w.timezone,
        'retentionDays', w.retention_days,
        'storePayloads', w.store_payloads,
        'role', m.role
      )
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where m.user_id = v_uid
      order by (m.role = 'owner') desc, m.created_at
      limit 1
    )
  )
  into v_result
  from auth.users u
  left join public.profiles p on p.user_id = u.id
  where u.id = v_uid;

  return v_result;
end;
$$;

revoke all on function public.get_session_context() from public, anon;
grant execute on function public.get_session_context() to authenticated;

-- ---------------------------------------------------------------------------
-- Команда: первичная настройка профиля (/setup)
-- ---------------------------------------------------------------------------

create or replace function public.complete_setup(
  p_display_name text,
  p_timezone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_display_name, ''));
  v_workspace_id uuid;
begin
  if v_uid is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  if char_length(v_name) not between 1 and 80 then
    perform private.raise_app_error('VALIDATION_FAILED', 'Имя должно содержать от 1 до 80 символов.', '22023');
  end if;

  if not private.is_valid_timezone(p_timezone) then
    perform private.raise_app_error('VALIDATION_FAILED', 'Выберите часовой пояс из списка.', '22023');
  end if;

  -- Настройку проходят только участники пространства. Пользователь,
  -- созданный в обход owner:init, доступа не получает.
  select m.workspace_id into v_workspace_id
  from public.workspace_members m
  where m.user_id = v_uid
  order by (m.role = 'owner') desc, m.created_at
  limit 1;

  if v_workspace_id is null then
    perform private.raise_app_error('FORBIDDEN', 'Учётная запись не состоит ни в одном пространстве.', '42501');
  end if;

  insert into public.profiles (user_id, display_name, timezone, onboarded_at)
  values (v_uid, v_name, p_timezone, now())
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        timezone = excluded.timezone,
        onboarded_at = coalesce(public.profiles.onboarded_at, now());

  -- Часовой пояс пространства по умолчанию берём у владельца при первой настройке.
  update public.workspaces w
     set timezone = p_timezone
   where w.id = v_workspace_id
     and w.timezone = 'UTC'
     and exists (
       select 1 from public.workspace_members m
       where m.workspace_id = w.id and m.user_id = v_uid and m.role = 'owner'
     );

  perform private.audit(v_workspace_id, v_uid, 'profile.setup_completed', 'profile', v_uid::text);

  return public.get_session_context();
end;
$$;

revoke all on function public.complete_setup(text, text) from public, anon;
grant execute on function public.complete_setup(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Команда: настройки профиля и пространства (/settings)
-- ---------------------------------------------------------------------------

-- Каждый параметр необязателен: null означает «не менять».
create or replace function public.update_settings(
  p_display_name text default null,
  p_timezone text default null,
  p_workspace_id uuid default null,
  p_workspace_name text default null,
  p_workspace_timezone text default null,
  p_retention_days integer default null,
  p_store_payloads boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_changes jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  -- Профиль
  if p_display_name is not null then
    if char_length(btrim(p_display_name)) not between 1 and 80 then
      perform private.raise_app_error('VALIDATION_FAILED', 'Имя должно содержать от 1 до 80 символов.', '22023');
    end if;
    update public.profiles set display_name = btrim(p_display_name) where user_id = v_uid;
    v_changes := v_changes || jsonb_build_object('displayName', true);
  end if;

  if p_timezone is not null then
    if not private.is_valid_timezone(p_timezone) then
      perform private.raise_app_error('VALIDATION_FAILED', 'Выберите часовой пояс из списка.', '22023');
    end if;
    update public.profiles set timezone = p_timezone where user_id = v_uid;
    v_changes := v_changes || jsonb_build_object('timezone', true);
  end if;

  -- Пространство: только Owner и Admin
  if p_workspace_name is not null or p_workspace_timezone is not null
     or p_retention_days is not null or p_store_payloads is not null then

    if p_workspace_id is null then
      perform private.raise_app_error('VALIDATION_FAILED', 'Не указано пространство.', '22023');
    end if;

    perform private.require_role(p_workspace_id, array['owner', 'admin']::public.workspace_role[]);

    if p_workspace_name is not null and char_length(btrim(p_workspace_name)) not between 1 and 80 then
      perform private.raise_app_error('VALIDATION_FAILED', 'Название должно содержать от 1 до 80 символов.', '22023');
    end if;

    if p_workspace_timezone is not null and not private.is_valid_timezone(p_workspace_timezone) then
      perform private.raise_app_error('VALIDATION_FAILED', 'Выберите часовой пояс из списка.', '22023');
    end if;

    if p_retention_days is not null and p_retention_days not in (1, 7, 30) then
      perform private.raise_app_error('VALIDATION_FAILED', 'Срок хранения может быть 1, 7 или 30 дней.', '22023');
    end if;

    update public.workspaces
       set name = coalesce(btrim(p_workspace_name), name),
           timezone = coalesce(p_workspace_timezone, timezone),
           retention_days = coalesce(p_retention_days, retention_days),
           store_payloads = coalesce(p_store_payloads, store_payloads)
     where id = p_workspace_id;

    v_changes := v_changes || jsonb_strip_nulls(jsonb_build_object(
      'workspaceName', case when p_workspace_name is not null then true end,
      'workspaceTimezone', case when p_workspace_timezone is not null then true end,
      'retentionDays', p_retention_days,
      'storePayloads', p_store_payloads
    ));
  end if;

  perform private.audit(p_workspace_id, v_uid, 'settings.updated', 'settings', v_uid::text, v_changes);

  return public.get_session_context();
end;
$$;

revoke all on function public.update_settings(text, text, uuid, text, text, integer, boolean) from public, anon;
grant execute on function public.update_settings(text, text, uuid, text, text, integer, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Справочник часовых поясов для форм
-- ---------------------------------------------------------------------------

create or replace function public.list_timezones()
returns table (name text, utc_offset interval)
language sql
stable
security definer
set search_path = ''
as $$
  select z.name, z.utc_offset
  from pg_catalog.pg_timezone_names z
  where z.name ~ '^(Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific)/'
     or z.name = 'UTC'
  order by z.utc_offset, z.name;
$$;

revoke all on function public.list_timezones() from public, anon;
grant execute on function public.list_timezones() to authenticated;
