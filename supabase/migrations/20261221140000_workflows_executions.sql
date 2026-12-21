-- FlowForge · Этап 2 · Процессы, версии, запуски и очередь шагов.
--
-- Поток одного запуска (ТЗ, раздел 7.2):
--   api_start_execution  — создаёт запуск, рабочее состояние и сообщение в очереди
--                          workflow_steps в одной транзакции и будит runner;
--   runner_claim_batch   — runner забирает сообщения, сверяет поколение и аренду,
--                          фиксирует начало попытки до выполнения блока;
--   runner_finish_step   — проверяет маркер аренды, сохраняет результат, удаляет
--                          сообщение и ставит следующий шаг в очередь.
--
-- Команды доступны только service_role: Edge Function `api` проверяет JWT
-- и передаёт ID пользователя, функция сама проверяет его роль в пространстве.
-- Браузер читает таблицы public только через RLS.

create extension if not exists pgmq;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Типы
-- ---------------------------------------------------------------------------

create type public.trigger_type as enum ('manual', 'webhook', 'schedule');
create type public.execution_status as enum ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'uncertain');
create type public.execution_mode as enum ('production', 'test');
create type public.execution_source as enum ('manual', 'webhook', 'schedule', 'retry', 'test');
create type public.attempt_status as enum ('running', 'succeeded', 'failed', 'interrupted', 'uncertain');

-- ---------------------------------------------------------------------------
-- Вспомогательные функции
-- ---------------------------------------------------------------------------

create or replace function private.bump_row_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.row_revision := old.row_revision + 1;
  return new;
end;
$$;

-- Отпечаток JSON для идемпотентности. Текст jsonb канонический: порядок ключей
-- и пробелы нормализованы, поэтому одинаковые объекты дают одинаковый хеш.
create or replace function private.json_fingerprint(p_value jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(coalesce(p_value, 'null'::jsonb)::text, 'UTF8'), 'sha256'), 'hex');
$$;

create or replace function private.graph_node(p_graph jsonb, p_node_id text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select n from jsonb_array_elements(coalesce(p_graph -> 'nodes', '[]'::jsonb)) n where n ->> 'id' = p_node_id limit 1;
$$;

create or replace function private.graph_trigger(p_graph jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select n
  from jsonb_array_elements(coalesce(p_graph -> 'nodes', '[]'::jsonb)) n
  where n ->> 'type' in ('manual', 'webhook', 'schedule')
  limit 1;
$$;

-- Тип операции блока: повтор после сбоя безопасен только для блоков без внешнего эффекта.
create or replace function private.node_effect(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_type in ('http', 'telegram') then 'external' else 'none' end;
$$;

-- Роль указанного пользователя. Команды service_role получают ID из проверенного JWT.
create or replace function private.require_actor_role(
  p_actor_id uuid,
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
  if p_actor_id is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  select m.role into v_role
  from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.user_id = p_actor_id;

  if v_role is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  if not (v_role = any (p_allowed)) then
    perform private.raise_app_error('FORBIDDEN', 'Недостаточно прав в пространстве.', '42501');
  end if;
  return v_role;
end;
$$;

-- ---------------------------------------------------------------------------
-- Процессы и неизменяемые версии
-- ---------------------------------------------------------------------------

create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  draft_graph jsonb not null check (jsonb_typeof(draft_graph) = 'object' and octet_length(draft_graph::text) <= 524288),
  revision integer not null default 1 check (revision > 0),
  published_version_id uuid,
  trigger_type public.trigger_type,
  is_active boolean not null default false,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  constraint workflows_active_requires_version check (not is_active or published_version_id is not null),
  constraint workflows_archived_inactive check (archived_at is null or not is_active)
);

create index workflows_workspace_idx on public.workflows (workspace_id, archived_at, updated_at desc);

create trigger workflows_touch_updated_at
  before update on public.workflows
  for each row execute function private.touch_updated_at();

create table public.workflow_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  workflow_id uuid not null,
  number integer not null check (number > 0),
  draft_revision integer not null,
  graph jsonb not null,
  trigger_type public.trigger_type not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, workflow_id) references public.workflows (workspace_id, id) on delete cascade,
  unique (workflow_id, number),
  unique (workflow_id, draft_revision),
  unique (id, workflow_id)
);

alter table public.workflows
  add constraint workflows_published_version_fk
  foreign key (published_version_id, id) references public.workflow_versions (id, workflow_id);

-- Опубликованный снимок не редактируется: уже принятые запуски выполняются ровно по нему.
create or replace function private.forbid_version_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = '55000', message = 'VERSION_IMMUTABLE', detail = 'Опубликованная версия не изменяется.';
end;
$$;

create trigger workflow_versions_immutable
  before update on public.workflow_versions
  for each row execute function private.forbid_version_update();

-- ---------------------------------------------------------------------------
-- Запуски и попытки шагов
-- ---------------------------------------------------------------------------

create table public.executions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  workflow_id uuid not null,
  version_id uuid,
  mode public.execution_mode not null default 'production',
  source public.execution_source not null,
  status public.execution_status not null default 'queued',
  row_revision bigint not null default 1,
  current_node_id text,
  error_code text,
  retry_of uuid references public.executions (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, workflow_id) references public.workflows (workspace_id, id) on delete cascade,
  foreign key (version_id, workflow_id) references public.workflow_versions (id, workflow_id),
  constraint executions_production_has_version check (mode = 'test' or version_id is not null),
  constraint executions_finished_when_final check (
    (status in ('succeeded', 'failed', 'cancelled', 'uncertain')) = (finished_at is not null)
  )
);

create index executions_workspace_created_idx on public.executions (workspace_id, created_at desc, id desc);
create index executions_workflow_created_idx on public.executions (workflow_id, created_at desc, id desc);
create index executions_active_idx on public.executions (workspace_id, status)
  where status in ('queued', 'running', 'waiting');
create index executions_actor_rate_idx on public.executions (created_by, created_at desc)
  where source in ('manual', 'test', 'retry');

create trigger executions_row_revision
  before update on public.executions
  for each row execute function private.bump_row_revision();

create table public.step_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  execution_id uuid not null,
  node_id text not null,
  node_type text not null,
  attempt_no integer not null check (attempt_no > 0),
  seq integer not null check (seq > 0),
  status public.attempt_status not null default 'running',
  row_revision bigint not null default 1,
  port text,
  error_code text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (workspace_id, execution_id) references public.executions (workspace_id, id) on delete cascade,
  unique (execution_id, node_id, attempt_no),
  constraint step_attempts_finished check ((status = 'running') = (finished_at is null))
);

create index step_attempts_execution_idx on public.step_attempts (execution_id, seq, attempt_no);

create trigger step_attempts_row_revision
  before update on public.step_attempts
  for each row execute function private.bump_row_revision();

-- ---------------------------------------------------------------------------
-- Закрытое рабочее состояние
-- ---------------------------------------------------------------------------

create table private.execution_runtime (
  execution_id uuid primary key references public.executions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  generation integer not null default 1,
  step_index integer not null default 0,
  current_node_id text,
  current_attempt_id uuid references public.step_attempts (id) on delete set null,
  lease_token uuid,
  lease_until timestamptz,
  resume_at timestamptz,
  cancel_requested_at timestamptz,
  deadline_at timestamptz not null,
  test_snapshot jsonb
);

create index execution_runtime_lease_idx on private.execution_runtime (lease_until) where lease_until is not null;
create index execution_runtime_resume_idx on private.execution_runtime (resume_at) where resume_at is not null;

-- Вход запуска и результаты шагов, нужные для подстановок {{steps.<id>.output}}.
create table private.execution_payloads (
  execution_id uuid primary key references public.executions (id) on delete cascade,
  trigger jsonb not null,
  outputs jsonb not null default '{}'::jsonb,
  expires_at timestamptz
);

create index execution_payloads_expires_idx on private.execution_payloads (expires_at) where expires_at is not null;

create table private.step_details (
  attempt_id uuid primary key references public.step_attempts (id) on delete cascade,
  execution_id uuid not null references public.executions (id) on delete cascade,
  input jsonb,
  output jsonb,
  note jsonb,
  error_message text,
  error_path text
);

create index step_details_execution_idx on private.step_details (execution_id);

create table private.event_keys (
  scope text not null,
  event_key text not null,
  payload_fingerprint text not null,
  execution_id uuid not null references public.executions (id) on delete cascade,
  expires_at timestamptz not null,
  primary key (scope, event_key)
);

create index event_keys_expires_idx on private.event_keys (expires_at);

-- ---------------------------------------------------------------------------
-- RLS: клиент только читает данные своих пространств
-- ---------------------------------------------------------------------------

alter table public.workflows enable row level security;
alter table public.workflow_versions enable row level security;
alter table public.executions enable row level security;
alter table public.step_attempts enable row level security;
alter table private.execution_runtime enable row level security;
alter table private.execution_payloads enable row level security;
alter table private.step_details enable row level security;
alter table private.event_keys enable row level security;

create policy "workflows: читать процессы своих пространств"
  on public.workflows for select to authenticated
  using ((select private.is_member(workspace_id)));

create policy "workflow_versions: читать версии своих пространств"
  on public.workflow_versions for select to authenticated
  using ((select private.is_member(workspace_id)));

create policy "executions: читать запуски своих пространств"
  on public.executions for select to authenticated
  using ((select private.is_member(workspace_id)));

create policy "step_attempts: читать попытки своих пространств"
  on public.step_attempts for select to authenticated
  using ((select private.is_member(workspace_id)));

revoke all on public.workflows, public.workflow_versions, public.executions, public.step_attempts from anon, authenticated;
grant select on public.workflows, public.workflow_versions, public.executions, public.step_attempts to authenticated;
grant all on public.workflows, public.workflow_versions, public.executions, public.step_attempts to service_role;
revoke all on all tables in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Очередь и вызов runner
-- ---------------------------------------------------------------------------

select pgmq.create('workflow_steps');

create or replace function private.enqueue_step(p_execution_id uuid, p_node_id text, p_generation integer)
returns void
language sql
security definer
set search_path = ''
as $$
  select pgmq.send(
    'workflow_steps',
    jsonb_build_object('executionId', p_execution_id, 'nodeId', p_node_id, 'generation', p_generation)
  );
$$;

-- Адрес runner и внутренний ключ лежат в Vault. Их задаёт `pnpm runner:configure`.
create or replace function private.runner_secret(p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1;
$$;

-- Вызывает runner через pg_net, только если в очереди есть видимые сообщения.
-- pg_net отправляет запрос после фиксации транзакции, поэтому runner увидит задание.
create or replace function private.dispatch_runner()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  if not exists (select 1 from pgmq.q_workflow_steps where vt <= clock_timestamp()) then
    return false;
  end if;

  v_url := private.runner_secret('flowforge_runner_url');
  v_key := private.runner_secret('flowforge_runner_key');
  if v_url is null or v_key is null then
    return false;
  end if;

  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-FlowForge-Runner-Key', v_key),
    timeout_milliseconds := 2000
  );
  return true;
end;
$$;

-- Резервный обход для восстановления после сбоев (ТЗ, раздел 8.2).
select cron.schedule('flowforge-dispatch-runner', '5 seconds', 'select private.dispatch_runner()');

-- Обход каждые 5 секунд пишет строку в журнал pg_cron: храним только последние сутки.
select cron.schedule(
  'flowforge-cron-history-cleanup',
  '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$
);

-- Настройка адреса и ключа runner. Ключ передаётся только сервером.
create or replace function public.admin_configure_runner(p_url text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_url is null or p_url !~ '^https?://' then
    perform private.raise_app_error('VALIDATION_FAILED', 'Адрес runner должен начинаться с http:// или https://.');
  end if;
  if p_key is null or char_length(p_key) < 32 then
    perform private.raise_app_error('VALIDATION_FAILED', 'Ключ runner должен быть не короче 32 символов.');
  end if;

  select id into v_id from vault.secrets where name = 'flowforge_runner_url';
  if v_id is null then
    perform vault.create_secret(p_url, 'flowforge_runner_url', 'FlowForge: адрес Edge Function runner');
  else
    perform vault.update_secret(v_id, p_url);
  end if;

  select id into v_id from vault.secrets where name = 'flowforge_runner_key';
  if v_id is null then
    perform vault.create_secret(p_key, 'flowforge_runner_key', 'FlowForge: внутренний ключ вызова runner');
  else
    perform vault.update_secret(v_id, p_key);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Команды процессов (вызывает Edge Function api)
-- ---------------------------------------------------------------------------

create or replace function public.api_create_workflow(
  p_actor_id uuid,
  p_workspace_id uuid,
  p_name text,
  p_graph jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  perform private.require_actor_role(p_actor_id, p_workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  if char_length(v_name) not between 1 and 80 then
    perform private.raise_app_error('VALIDATION_FAILED', 'Название процесса: от 1 до 80 символов.');
  end if;
  if p_graph is null or jsonb_typeof(p_graph) <> 'object' then
    perform private.raise_app_error('VALIDATION_FAILED', 'Схема должна быть JSON-объектом.');
  end if;
  if octet_length(p_graph::text) > 524288 then
    perform private.raise_app_error('PAYLOAD_TOO_LARGE', 'Схема занимает больше 512 КиБ.');
  end if;

  insert into public.workflows (workspace_id, name, draft_graph, created_by, updated_by)
  values (p_workspace_id, v_name, p_graph, p_actor_id, p_actor_id)
  returning id into v_id;

  perform private.audit(p_workspace_id, p_actor_id, 'workflow.create', 'workflow', v_id::text, '{}'::jsonb);
  return jsonb_build_object('id', v_id, 'revision', 1);
end;
$$;

-- Публикация. Edge Function проверяет черновик движком при ревизии expected,
-- здесь под блокировкой убеждаемся, что записываем именно этот снимок.
create or replace function public.api_publish_workflow(
  p_actor_id uuid,
  p_workflow_id uuid,
  p_expected_revision integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wf public.workflows;
  v_version public.workflow_versions;
  v_trigger jsonb;
begin
  select * into v_wf from public.workflows where id = p_workflow_id for update;
  if v_wf.id is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  perform private.require_actor_role(p_actor_id, v_wf.workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  if v_wf.archived_at is not null then
    perform private.raise_app_error('CONFLICT', 'Процесс в архиве. Восстановите его перед публикацией.', '55000');
  end if;

  -- Сетевой повтор той же публикации возвращает уже созданную версию.
  select * into v_version from public.workflow_versions
  where workflow_id = v_wf.id and draft_revision = p_expected_revision;
  if v_version.id is not null then
    return jsonb_build_object(
      'versionId', v_version.id, 'number', v_version.number, 'active', v_wf.is_active, 'duplicate', true
    );
  end if;

  if v_wf.revision <> p_expected_revision then
    perform private.raise_app_error('REVISION_CONFLICT', 'Схему изменили. Обновите страницу и проверьте изменения.', '40001');
  end if;

  v_trigger := private.graph_trigger(v_wf.draft_graph);
  if v_trigger is null then
    perform private.raise_app_error('INVALID_GRAPH', 'Добавьте блок запуска.', '22023');
  end if;

  insert into public.workflow_versions (workspace_id, workflow_id, number, draft_revision, graph, trigger_type, created_by)
  values (
    v_wf.workspace_id,
    v_wf.id,
    coalesce((select max(number) from public.workflow_versions where workflow_id = v_wf.id), 0) + 1,
    v_wf.revision,
    v_wf.draft_graph,
    (v_trigger ->> 'type')::public.trigger_type,
    p_actor_id
  )
  returning * into v_version;

  update public.workflows
  set published_version_id = v_version.id,
      trigger_type = v_version.trigger_type,
      updated_by = p_actor_id
  where id = v_wf.id;

  perform private.audit(v_wf.workspace_id, p_actor_id, 'workflow.publish', 'workflow', v_wf.id::text,
    jsonb_build_object('version', v_version.number));

  return jsonb_build_object(
    'versionId', v_version.id, 'number', v_version.number, 'active', v_wf.is_active, 'duplicate', false
  );
end;
$$;

create or replace function public.api_set_workflow_state(
  p_actor_id uuid,
  p_workflow_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wf public.workflows;
begin
  select * into v_wf from public.workflows where id = p_workflow_id for update;
  if v_wf.id is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  perform private.require_actor_role(p_actor_id, v_wf.workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  case p_action
    when 'activate' then
      if v_wf.archived_at is not null then
        perform private.raise_app_error('CONFLICT', 'Процесс в архиве. Сначала восстановите его.', '55000');
      end if;
      if v_wf.published_version_id is null then
        perform private.raise_app_error('CONFLICT', 'Опубликуйте процесс, прежде чем включать его.', '55000');
      end if;
      update public.workflows set is_active = true, updated_by = p_actor_id where id = v_wf.id returning * into v_wf;
    when 'deactivate' then
      update public.workflows set is_active = false, updated_by = p_actor_id where id = v_wf.id returning * into v_wf;
    when 'archive' then
      update public.workflows
      set is_active = false, archived_at = coalesce(archived_at, now()), updated_by = p_actor_id
      where id = v_wf.id returning * into v_wf;
    when 'restore' then
      update public.workflows set archived_at = null, is_active = false, updated_by = p_actor_id
      where id = v_wf.id returning * into v_wf;
    else
      perform private.raise_app_error('VALIDATION_FAILED', 'Неизвестное действие.');
  end case;

  perform private.audit(v_wf.workspace_id, p_actor_id, 'workflow.' || p_action, 'workflow', v_wf.id::text, '{}'::jsonb);
  return jsonb_build_object('id', v_wf.id, 'isActive', v_wf.is_active, 'archivedAt', v_wf.archived_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- Запуск процесса
-- ---------------------------------------------------------------------------

create or replace function public.api_start_execution(
  p_actor_id uuid,
  p_workflow_id uuid,
  p_input jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wf public.workflows;
  v_version public.workflow_versions;
  v_trigger jsonb;
  v_scope text;
  v_fingerprint text;
  v_existing private.event_keys;
  v_execution_id uuid;
  v_recent integer;
begin
  select * into v_wf from public.workflows where id = p_workflow_id for share;
  if v_wf.id is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  perform private.require_actor_role(p_actor_id, v_wf.workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  if p_input is null or jsonb_typeof(p_input) <> 'object' then
    perform private.raise_app_error('VALIDATION_FAILED', 'Входные данные должны быть JSON-объектом.');
  end if;
  if octet_length(p_input::text) > 262144 then
    perform private.raise_app_error('PAYLOAD_TOO_LARGE', 'Входные данные больше 256 КиБ.');
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_.:-]{8,128}$' then
    perform private.raise_app_error('VALIDATION_FAILED', 'Нужен корректный ключ идемпотентности.');
  end if;

  -- Повтор запроса с тем же ключом: прежний ID или конфликт при другом теле.
  v_scope := 'manual:' || p_actor_id || ':' || v_wf.id;
  v_fingerprint := private.json_fingerprint(p_input);
  delete from private.event_keys where scope = v_scope and event_key = p_idempotency_key and expires_at <= now();
  select * into v_existing from private.event_keys where scope = v_scope and event_key = p_idempotency_key;
  if v_existing.execution_id is not null then
    if v_existing.payload_fingerprint <> v_fingerprint then
      perform private.raise_app_error('IDEMPOTENCY_CONFLICT', 'Этот ключ уже использован с другими данными.', '23505');
    end if;
    return jsonb_build_object('executionId', v_existing.execution_id, 'duplicate', true);
  end if;

  if v_wf.archived_at is not null or not v_wf.is_active or v_wf.published_version_id is null then
    perform private.raise_app_error('WORKFLOW_INACTIVE', 'Процесс выключен. Включите его, чтобы запускать.', '55000');
  end if;

  select * into v_version from public.workflow_versions where id = v_wf.published_version_id;
  if v_version.trigger_type <> 'manual' then
    perform private.raise_app_error('CONFLICT', 'Этот процесс запускается не вручную.', '55000');
  end if;

  -- Не больше 30 ручных запусков в минуту на пользователя (ТЗ, раздел 11.3).
  select count(*) into v_recent from public.executions
  where created_by = p_actor_id and source in ('manual', 'test', 'retry') and created_at > now() - interval '1 minute';
  if v_recent >= 30 then
    perform private.raise_app_error('RATE_LIMITED', 'Слишком много запусков. Подождите минуту.', '54000');
  end if;

  v_trigger := private.graph_trigger(v_version.graph);

  insert into public.executions (workspace_id, workflow_id, version_id, mode, source, status, current_node_id, created_by)
  values (v_wf.workspace_id, v_wf.id, v_version.id, 'production', 'manual', 'queued', v_trigger ->> 'id', p_actor_id)
  returning id into v_execution_id;

  insert into private.execution_runtime (execution_id, workspace_id, current_node_id, deadline_at)
  values (v_execution_id, v_wf.workspace_id, v_trigger ->> 'id', now() + interval '2 hours');

  insert into private.execution_payloads (execution_id, trigger) values (v_execution_id, p_input);

  insert into private.event_keys (scope, event_key, payload_fingerprint, execution_id, expires_at)
  values (v_scope, p_idempotency_key, v_fingerprint, v_execution_id, now() + interval '24 hours');

  perform private.enqueue_step(v_execution_id, v_trigger ->> 'id', 1);
  perform private.dispatch_runner();

  return jsonb_build_object('executionId', v_execution_id, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Runner: захват и завершение шагов
-- ---------------------------------------------------------------------------

-- Завершает запуск: фиксирует итог и удаляет промежуточные результаты шагов.
create or replace function private.finalize_execution(
  p_execution_id uuid,
  p_status public.execution_status,
  p_error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store boolean;
begin
  update public.executions
  set status = p_status,
      error_code = p_error_code,
      started_at = coalesce(started_at, now()),
      finished_at = now()
  where id = p_execution_id;

  update private.execution_runtime
  set lease_token = null, lease_until = null, current_attempt_id = null, resume_at = null
  where execution_id = p_execution_id;

  select w.store_payloads into v_store
  from public.executions e join public.workspaces w on w.id = e.workspace_id
  where e.id = p_execution_id;

  -- Вход для повтора хранится до 24 часов, при «Не сохранять содержимое» — удаляется сразу.
  if coalesce(v_store, true) then
    update private.execution_payloads
    set outputs = '{}'::jsonb, expires_at = now() + interval '24 hours'
    where execution_id = p_execution_id;
  else
    delete from private.execution_payloads where execution_id = p_execution_id;
    update private.step_details set input = null, output = null, note = null where execution_id = p_execution_id;
  end if;
end;
$$;

create or replace function public.runner_claim_batch(p_runner_key text, p_limit integer default 2)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected text := private.runner_secret('flowforge_runner_key');
  v_msg record;
  v_runtime private.execution_runtime;
  v_execution public.executions;
  v_node jsonb;
  v_attempt_id uuid;
  v_attempt_no integer;
  v_lease uuid;
  v_jobs jsonb := '[]'::jsonb;
  v_graph jsonb;
  v_payload private.execution_payloads;
  v_prev public.step_attempts;
begin
  if v_expected is null or p_runner_key is null
     or extensions.digest(p_runner_key, 'sha256') <> extensions.digest(v_expected, 'sha256') then
    perform private.raise_app_error('UNAUTHENTICATED', 'Неверный ключ runner.', '28000');
  end if;

  for v_msg in
    select msg_id, message from pgmq.read('workflow_steps', 60, least(greatest(coalesce(p_limit, 2), 1), 10))
  loop
    select * into v_runtime from private.execution_runtime
    where execution_id = (v_msg.message ->> 'executionId')::uuid
    for update;

    select * into v_execution from public.executions where id = v_runtime.execution_id;

    -- Устаревшее или повторное сообщение удаляется без исполнения.
    if v_runtime.execution_id is null
       or v_execution.status not in ('queued', 'running')
       or v_runtime.generation <> (v_msg.message ->> 'generation')::integer
       or v_runtime.current_node_id is distinct from v_msg.message ->> 'nodeId' then
      perform pgmq.delete('workflow_steps', v_msg.msg_id);
      continue;
    end if;

    -- Шаг выполняет другой обработчик: сообщение вернётся после окна скрытия.
    if v_runtime.lease_until is not null and v_runtime.lease_until > now() then
      continue;
    end if;

    if v_runtime.deadline_at <= now() then
      perform private.finalize_execution(v_execution.id, 'failed', 'EXECUTION_TIMEOUT');
      perform pgmq.delete('workflow_steps', v_msg.msg_id);
      continue;
    end if;

    if v_runtime.cancel_requested_at is not null then
      perform private.finalize_execution(v_execution.id, 'cancelled', null);
      perform pgmq.delete('workflow_steps', v_msg.msg_id);
      continue;
    end if;

    select graph into v_graph from public.workflow_versions where id = v_execution.version_id;
    v_graph := coalesce(v_graph, v_runtime.test_snapshot);
    v_node := private.graph_node(v_graph, v_runtime.current_node_id);
    if v_node is null then
      perform private.finalize_execution(v_execution.id, 'failed', 'GRAPH_INVALID');
      perform pgmq.delete('workflow_steps', v_msg.msg_id);
      continue;
    end if;

    -- Предыдущая попытка не завершилась: аренда истекла, обработчик потерян.
    if v_runtime.current_attempt_id is not null then
      select * into v_prev from public.step_attempts where id = v_runtime.current_attempt_id;
      if v_prev.status = 'running' then
        if private.node_effect(v_prev.node_type) = 'external' then
          -- Внешний сервис мог выполнить действие: автоматический повтор запрещён.
          update public.step_attempts set status = 'uncertain', finished_at = now(), error_code = 'LEASE_EXPIRED'
          where id = v_prev.id;
          perform private.finalize_execution(v_execution.id, 'uncertain', 'LEASE_EXPIRED');
          perform pgmq.delete('workflow_steps', v_msg.msg_id);
          continue;
        end if;
        update public.step_attempts set status = 'interrupted', finished_at = now(), error_code = 'LEASE_EXPIRED'
        where id = v_prev.id;
      end if;
    end if;

    select coalesce(max(attempt_no), 0) + 1 into v_attempt_no
    from public.step_attempts where execution_id = v_execution.id and node_id = v_runtime.current_node_id;

    insert into public.step_attempts (workspace_id, execution_id, node_id, node_type, attempt_no, seq)
    values (
      v_execution.workspace_id, v_execution.id, v_runtime.current_node_id, v_node ->> 'type', v_attempt_no,
      v_runtime.step_index + 1
    )
    returning id into v_attempt_id;

    v_lease := gen_random_uuid();
    update private.execution_runtime
    set lease_token = v_lease,
        lease_until = now() + interval '60 seconds',
        current_attempt_id = v_attempt_id,
        step_index = step_index + case when v_attempt_no = 1 then 1 else 0 end
    where execution_id = v_execution.id;

    update public.executions
    set status = 'running', started_at = coalesce(started_at, now()), current_node_id = v_runtime.current_node_id
    where id = v_execution.id;

    select * into v_payload from private.execution_payloads where execution_id = v_execution.id;

    v_jobs := v_jobs || jsonb_build_array(jsonb_build_object(
      'messageId', v_msg.msg_id,
      'executionId', v_execution.id,
      'attemptId', v_attempt_id,
      'leaseToken', v_lease,
      'nodeId', v_runtime.current_node_id,
      'graph', v_graph,
      'trigger', coalesce(v_payload.trigger, '{}'::jsonb),
      'outputs', coalesce(v_payload.outputs, '{}'::jsonb),
      'deadlineAt', v_runtime.deadline_at
    ));
  end loop;

  return v_jobs;
end;
$$;

-- p_result: { status: succeeded|failed, port, output, input, note, nextNodeId, error: { code, message, path } }
create or replace function public.runner_finish_step(
  p_attempt_id uuid,
  p_lease_token uuid,
  p_message_id bigint,
  p_result jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.step_attempts;
  v_runtime private.execution_runtime;
  v_store boolean;
  v_status text := p_result ->> 'status';
  v_next text := nullif(p_result ->> 'nextNodeId', '');
  v_graph jsonb;
  v_outputs jsonb;
  v_error_code text := p_result #>> '{error,code}';
begin
  select * into v_attempt from public.step_attempts where id = p_attempt_id;
  if v_attempt.id is null then
    return jsonb_build_object('accepted', false, 'reason', 'ATTEMPT_NOT_FOUND');
  end if;

  select * into v_runtime from private.execution_runtime where execution_id = v_attempt.execution_id for update;

  -- Опоздавший обработчик не перезаписывает результат: аренду уже получил другой.
  if v_runtime.lease_token is distinct from p_lease_token
     or v_runtime.current_attempt_id is distinct from p_attempt_id
     or v_attempt.status <> 'running' then
    return jsonb_build_object('accepted', false, 'reason', 'LEASE_LOST');
  end if;

  if v_status not in ('succeeded', 'failed') then
    perform private.raise_app_error('VALIDATION_FAILED', 'Неизвестный итог шага.');
  end if;

  select w.store_payloads into v_store from public.workspaces w where w.id = v_attempt.workspace_id;

  update public.step_attempts
  set status = v_status::public.attempt_status,
      port = case when v_status = 'succeeded' then p_result ->> 'port' end,
      error_code = case when v_status = 'failed' then coalesce(v_error_code, 'STEP_FAILED') end,
      finished_at = now()
  where id = p_attempt_id;

  insert into private.step_details (attempt_id, execution_id, input, output, note, error_message, error_path)
  values (
    p_attempt_id,
    v_attempt.execution_id,
    case when v_store then p_result -> 'input' end,
    case when v_store and v_status = 'succeeded' then p_result -> 'output' end,
    case when v_store then p_result -> 'note' end,
    left(p_result #>> '{error,message}', 1000),
    left(p_result #>> '{error,path}', 200)
  );

  perform pgmq.delete('workflow_steps', p_message_id);

  if v_status = 'failed' then
    update public.executions set current_node_id = v_attempt.node_id where id = v_attempt.execution_id;
    perform private.finalize_execution(v_attempt.execution_id, 'failed', coalesce(v_error_code, 'STEP_FAILED'));
    return jsonb_build_object('accepted', true, 'final', true, 'status', 'failed');
  end if;

  -- Совокупный объём результатов запуска — до 2 МиБ (ТЗ, раздел 11.3).
  update private.execution_payloads
  set outputs = outputs || jsonb_build_object(v_attempt.node_id, coalesce(p_result -> 'output', 'null'::jsonb))
  where execution_id = v_attempt.execution_id
  returning outputs into v_outputs;

  if octet_length(coalesce(v_outputs, '{}'::jsonb)::text) > 2097152 then
    perform private.finalize_execution(v_attempt.execution_id, 'failed', 'EXECUTION_DATA_LIMIT');
    return jsonb_build_object('accepted', true, 'final', true, 'status', 'failed');
  end if;

  if v_next is null then
    perform private.finalize_execution(v_attempt.execution_id, 'succeeded', null);
    return jsonb_build_object('accepted', true, 'final', true, 'status', 'succeeded');
  end if;

  select coalesce(v.graph, v_runtime.test_snapshot) into v_graph
  from public.executions e left join public.workflow_versions v on v.id = e.version_id
  where e.id = v_attempt.execution_id;
  if private.graph_node(v_graph, v_next) is null then
    perform private.finalize_execution(v_attempt.execution_id, 'failed', 'GRAPH_INVALID');
    return jsonb_build_object('accepted', true, 'final', true, 'status', 'failed');
  end if;

  update private.execution_runtime
  set generation = generation + 1,
      current_node_id = v_next,
      current_attempt_id = null,
      lease_token = null,
      lease_until = null
  where execution_id = v_attempt.execution_id
  returning * into v_runtime;

  update public.executions set current_node_id = v_next where id = v_attempt.execution_id;
  perform private.enqueue_step(v_attempt.execution_id, v_next, v_runtime.generation);

  return jsonb_build_object('accepted', true, 'final', false, 'status', 'running');
end;
$$;

-- ---------------------------------------------------------------------------
-- Детали запуска для интерфейса (с проверкой членства)
-- ---------------------------------------------------------------------------

create or replace function public.get_execution_details(p_execution_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_execution public.executions;
  v_workspace public.workspaces;
  v_result jsonb;
begin
  if (select auth.uid()) is null then
    perform private.raise_app_error('UNAUTHENTICATED', 'Требуется вход.', '28000');
  end if;

  select * into v_execution from public.executions where id = p_execution_id;
  if v_execution.id is null or not private.is_member(v_execution.workspace_id) then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;

  -- Срок хранения проверяется при чтении, даже если очистка ещё не прошла.
  select * into v_workspace from public.workspaces where id = v_execution.workspace_id;
  if v_execution.created_at < now() - make_interval(days => v_workspace.retention_days) then
    perform private.raise_app_error('NOT_FOUND', 'Запуск удалён по сроку хранения.', 'P0002');
  end if;

  select jsonb_build_object(
    'id', v_execution.id,
    'workflowId', v_execution.workflow_id,
    'workflowName', w.name,
    'versionNumber', v.number,
    'status', v_execution.status,
    'source', v_execution.source,
    'mode', v_execution.mode,
    'currentNodeId', v_execution.current_node_id,
    'errorCode', v_execution.error_code,
    'rowRevision', v_execution.row_revision,
    'createdAt', v_execution.created_at,
    'startedAt', v_execution.started_at,
    'finishedAt', v_execution.finished_at,
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n ->> 'id', 'type', n ->> 'type', 'name', n ->> 'name') order by ord)
      from jsonb_array_elements(v.graph -> 'nodes') with ordinality as t(n, ord)
    ), '[]'::jsonb),
    'trigger', (
      select p.trigger from private.execution_payloads p
      where p.execution_id = v_execution.id and (p.expires_at is null or p.expires_at > now())
    ),
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'nodeId', a.node_id,
        'nodeType', a.node_type,
        'attemptNo', a.attempt_no,
        'seq', a.seq,
        'status', a.status,
        'port', a.port,
        'errorCode', a.error_code,
        'errorMessage', d.error_message,
        'errorPath', d.error_path,
        'input', d.input,
        'output', d.output,
        'note', d.note,
        'startedAt', a.started_at,
        'finishedAt', a.finished_at
      ) order by a.seq, a.attempt_no)
      from public.step_attempts a
      left join private.step_details d on d.attempt_id = a.id
      where a.execution_id = v_execution.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.workflows w
  left join public.workflow_versions v on v.id = v_execution.version_id
  where w.id = v_execution.workflow_id;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Права на функции
-- ---------------------------------------------------------------------------

revoke all on function private.bump_row_revision() from public;
revoke all on function private.json_fingerprint(jsonb) from public;
revoke all on function private.graph_node(jsonb, text) from public;
revoke all on function private.graph_trigger(jsonb) from public;
revoke all on function private.node_effect(text) from public;
revoke all on function private.require_actor_role(uuid, uuid, public.workspace_role[]) from public;
revoke all on function private.forbid_version_update() from public;
revoke all on function private.enqueue_step(uuid, text, integer) from public;
revoke all on function private.runner_secret(text) from public;
revoke all on function private.dispatch_runner() from public;
revoke all on function private.finalize_execution(uuid, public.execution_status, text) from public;

revoke all on function public.admin_configure_runner(text, text) from public, anon, authenticated;
revoke all on function public.api_create_workflow(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.api_publish_workflow(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.api_set_workflow_state(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.api_start_execution(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.runner_claim_batch(text, integer) from public, anon, authenticated;
revoke all on function public.runner_finish_step(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.get_execution_details(uuid) from public, anon;

grant execute on function public.admin_configure_runner(text, text) to service_role;
grant execute on function public.api_create_workflow(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.api_publish_workflow(uuid, uuid, integer) to service_role;
grant execute on function public.api_set_workflow_state(uuid, uuid, text) to service_role;
grant execute on function public.api_start_execution(uuid, uuid, jsonb, text) to service_role;
grant execute on function public.runner_claim_batch(text, integer) to service_role;
grant execute on function public.runner_finish_step(uuid, uuid, bigint, jsonb) to service_role;
grant execute on function public.get_execution_details(uuid) to authenticated;
