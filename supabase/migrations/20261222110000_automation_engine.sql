-- История остаётся на месте. Старые задания используют исходную версию.
alter table public.executions add column outcome text check (outcome = 'filtered');
alter table private.execution_runtime add column resume_node_id text;
alter table private.execution_payloads add column fixtures jsonb not null default '{}';

-- Один порядок блокировок у отмены, пробуждения и runner.
create or replace function public.api_cancel_execution(p_actor_id uuid, p_execution_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.executions;
  r private.execution_runtime;
begin
  select * into r from private.execution_runtime where execution_id=p_execution_id for update;
  select * into e from public.executions where id=p_execution_id;
  if e.id is null then perform private.raise_app_error('NOT_FOUND','Запуск не найден.','P0002'); end if;
  perform private.require_actor_role(p_actor_id,e.workspace_id,array['owner','admin','editor']::public.workspace_role[]);
  if e.finished_at is null then
    update private.execution_runtime set cancel_requested_at=coalesce(cancel_requested_at,now())
    where execution_id=e.id returning * into r;
    if r.current_attempt_id is null then
      perform private.finalize_execution(e.id,'cancelled',null);
      e.status := 'cancelled';
    end if;
  end if;
  return jsonb_build_object('status',e.status,'cancelRequested',r.cancel_requested_at is not null);
end;
$$;
revoke all on function public.api_cancel_execution(uuid,uuid) from public,anon,authenticated;
grant execute on function public.api_cancel_execution(uuid,uuid) to service_role;

create or replace function private.resume_due()
returns void language plpgsql security definer set search_path = '' as $$
declare r private.execution_runtime;
begin
  for r in select rt.* from private.execution_runtime rt join public.executions e on e.id=rt.execution_id
    where e.finished_at is null and (rt.resume_at<=now() or rt.deadline_at<=now())
    and (rt.lease_until is null or rt.lease_until<=now())
    order by rt.resume_at limit 100 for update of rt skip locked
  loop
    if r.deadline_at<=now() then
      if exists (select 1 from public.step_attempts where id=r.current_attempt_id and private.node_effect(node_type)='external') then
        update public.step_attempts set status='uncertain',error_code='EXECUTION_TIMEOUT',finished_at=now() where id=r.current_attempt_id;
        perform private.finalize_execution(r.execution_id,'uncertain','EXECUTION_TIMEOUT');
      else
        update public.step_attempts set status='failed',error_code='EXECUTION_TIMEOUT',finished_at=now() where id=r.current_attempt_id;
        perform private.finalize_execution(r.execution_id,'failed','EXECUTION_TIMEOUT');
      end if;
    elsif r.resume_node_id is null then
      perform private.finalize_execution(r.execution_id,'succeeded',null);
    else
      update private.execution_runtime set current_node_id=r.resume_node_id,resume_node_id=null,resume_at=null,
        generation=generation+1 where execution_id=r.execution_id;
      update public.executions set status='queued', current_node_id=r.resume_node_id where id=r.execution_id;
      perform private.enqueue_step(r.execution_id,r.resume_node_id,r.generation+1);
    end if;
  end loop;
end;
$$;
revoke all on function private.resume_due() from public,anon,authenticated;
select cron.schedule('flowforge-dispatch-runner','5 seconds','select private.resume_due(); select private.dispatch_runner();');

create or replace function public.api_submit_execution(
  p_actor_id uuid,
  p_workflow_id uuid,
  p_input jsonb,
  p_idempotency_key text,
  p_request jsonb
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
  v_source public.execution_source := p_request->>'source';
  v_mode public.execution_mode := 'production';
  v_old public.executions;
  v_snapshot jsonb;
  v_fixtures jsonb := coalesce(p_request->'fixtures','{}');
  v_start text;
begin
  select * into v_wf from public.workflows where id = p_workflow_id for share;
  if v_wf.id is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  perform private.require_actor_role(p_actor_id, v_wf.workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  -- Сериализация повторов и общего лимита запусков одного пользователя.
  perform pg_advisory_xact_lock(hashtextextended('submit:'||p_actor_id,0));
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
  v_scope := v_source::text || ':' || p_actor_id || ':' || v_wf.id;
  v_fingerprint := private.json_fingerprint(case when v_source='manual' then p_input else jsonb_build_array(p_request,p_input) end);
  delete from private.event_keys where scope = v_scope and event_key = p_idempotency_key and expires_at <= now();
  select * into v_existing from private.event_keys where scope = v_scope and event_key = p_idempotency_key;
  if v_existing.execution_id is not null then
    if v_existing.payload_fingerprint <> v_fingerprint then
      perform private.raise_app_error('IDEMPOTENCY_CONFLICT', 'Этот ключ уже использован с другими данными.', '23505');
    end if;
    return jsonb_build_object('executionId', v_existing.execution_id, 'duplicate', true);
  end if;

  if v_source='test' then
    if v_wf.archived_at is not null then perform private.raise_app_error('CONFLICT','Восстановите процесс.'); end if;
    if v_wf.revision is distinct from (p_request->>'expectedRevision')::integer then
      perform private.raise_app_error('REVISION_CONFLICT','Обновите черновик.','40001');
    end if;
    v_mode := 'test';
    v_snapshot := v_wf.draft_graph;
    if p_request->>'nodeId' is not null then
      v_trigger := private.graph_node(v_snapshot,p_request->>'nodeId');
      if v_trigger is null then perform private.raise_app_error('NOT_FOUND','Блок не найден.'); end if;
      v_snapshot := jsonb_build_object('schemaVersion',1,'nodes',jsonb_build_array(v_trigger),'edges','[]'::jsonb);
    else
      v_trigger := private.graph_trigger(v_snapshot);
      v_fixtures := '{}';
    end if;
  elsif v_source='retry' then
    select * into v_old from public.executions where id=(p_request->>'retryOf')::uuid and workflow_id=v_wf.id;
    if v_old.id is null then perform private.raise_app_error('NOT_FOUND','Запуск недоступен.'); end if;
    if v_old.finished_at is null or v_wf.archived_at is not null then
      perform private.raise_app_error('CONFLICT','Повтор сейчас недоступен.');
    end if;
    select trigger, fixtures into p_input, v_fixtures from private.execution_payloads
      where execution_id=v_old.id and expires_at>now() for share;
    if p_input is null then perform private.raise_app_error('CONFLICT','Исходные данные уже удалены.'); end if;
    v_mode := v_old.mode;
    select test_snapshot into v_snapshot from private.execution_runtime where execution_id=v_old.id;
    select * into v_version from public.workflow_versions where id=v_old.version_id;
    v_trigger := coalesce(private.graph_trigger(coalesce(v_snapshot,v_version.graph)), v_snapshot->'nodes'->0);
  elsif v_source='manual' then
  if v_wf.archived_at is not null or not v_wf.is_active or v_wf.published_version_id is null then
    perform private.raise_app_error('WORKFLOW_INACTIVE', 'Процесс выключен. Включите его, чтобы запускать.', '55000');
  end if;

  select * into v_version from public.workflow_versions where id = v_wf.published_version_id;
  if v_version.trigger_type <> 'manual' then
    perform private.raise_app_error('CONFLICT', 'Этот процесс запускается не вручную.', '55000');
  end if;

  v_trigger := private.graph_trigger(v_version.graph);
  else
    perform private.raise_app_error('VALIDATION_FAILED','Неизвестный источник.');
  end if;
  v_start := v_trigger->>'id';
  if v_start is null then perform private.raise_app_error('INVALID_GRAPH','Нет начального шага.'); end if;

  -- Не больше 30 ручных запусков в минуту на пользователя (ТЗ, раздел 11.3).
  select count(*) into v_recent from public.executions
  where created_by = p_actor_id and source in ('manual', 'test', 'retry') and created_at > now() - interval '1 minute';
  if v_recent >= 30 then
    perform private.raise_app_error('RATE_LIMITED', 'Слишком много запусков. Подождите минуту.', '54000');
  end if;

  insert into public.executions (workspace_id, workflow_id, version_id, mode, source, status, current_node_id, created_by, retry_of)
  values (v_wf.workspace_id, v_wf.id, v_version.id, v_mode, v_source, 'queued', v_start, p_actor_id, v_old.id)
  returning id into v_execution_id;

  insert into private.execution_runtime (execution_id, workspace_id, current_node_id, deadline_at, test_snapshot)
  values (v_execution_id, v_wf.workspace_id, v_start, now() + interval '2 hours', v_snapshot);

  insert into private.execution_payloads (execution_id, trigger, fixtures) values (v_execution_id, p_input, v_fixtures);

  insert into private.event_keys (scope, event_key, payload_fingerprint, execution_id, expires_at)
  values (v_scope, p_idempotency_key, v_fingerprint, v_execution_id, now() + interval '24 hours');

  perform private.enqueue_step(v_execution_id, v_trigger ->> 'id', 1);
  perform private.dispatch_runner();

  return jsonb_build_object('executionId', v_execution_id, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
revoke all on function public.api_submit_execution(uuid,uuid,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.api_submit_execution(uuid,uuid,jsonb,text,jsonb) to service_role;

create or replace function public.api_start_execution(p_actor_id uuid,p_workflow_id uuid,p_input jsonb,p_idempotency_key text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.api_submit_execution(p_actor_id,p_workflow_id,p_input,p_idempotency_key,'{"source":"manual"}');
$$;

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

    if v_runtime.current_attempt_id is not null and (v_runtime.cancel_requested_at is not null or v_runtime.deadline_at<=now()) then
      select * into v_prev from public.step_attempts where id=v_runtime.current_attempt_id;
      if private.node_effect(v_prev.node_type)='external' then
        update public.step_attempts set status='uncertain',finished_at=now(),error_code='LEASE_EXPIRED' where id=v_prev.id;
        perform private.finalize_execution(v_execution.id,'uncertain','LEASE_EXPIRED');
        perform pgmq.delete('workflow_steps',v_msg.msg_id);
        continue;
      end if;
      update public.step_attempts set status='interrupted',finished_at=now(),error_code='LEASE_EXPIRED' where id=v_prev.id;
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
      v_runtime.step_index + case when v_attempt_no=1 then 1 else 0 end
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
      'outputs', v_payload.fixtures || v_payload.outputs, 'mode', v_execution.mode, 'attemptNo', v_attempt_no,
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
  if v_runtime.lease_until <= clock_timestamp() or v_runtime.lease_token is distinct from p_lease_token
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

  if v_runtime.cancel_requested_at is not null then
    perform private.finalize_execution(v_attempt.execution_id,'cancelled',null);
    return jsonb_build_object('accepted',true,'final',true,'status','cancelled');
  end if;
  if v_runtime.deadline_at<=clock_timestamp() then
    perform private.finalize_execution(v_attempt.execution_id,'failed','EXECUTION_TIMEOUT');
    return jsonb_build_object('accepted',true,'final',true,'status','failed');
  end if;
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

  if octet_length(v_outputs::text) + (select octet_length(trigger::text)+octet_length(fixtures::text) from private.execution_payloads where execution_id=v_attempt.execution_id) > 2097152 then
    perform private.finalize_execution(v_attempt.execution_id, 'failed', 'EXECUTION_DATA_LIMIT');
    return jsonb_build_object('accepted', true, 'final', true, 'status', 'failed');
  end if;

  if v_attempt.node_type='delay' and (p_result->>'delaySeconds')::integer between 1 and 3600 then
    update private.execution_runtime set resume_at=clock_timestamp()+make_interval(secs=>(p_result->>'delaySeconds')::int),
      resume_node_id=v_next, current_attempt_id=null, lease_until=null, lease_token=null
    where execution_id=v_attempt.execution_id;
    update public.executions set status='waiting' where id=v_attempt.execution_id;
    return jsonb_build_object('accepted',true,'final',false,'status','waiting');
  end if;
  if v_attempt.node_type='filter' and p_result->>'port'='filtered' then
    update public.executions set outcome='filtered' where id=v_attempt.execution_id;
    v_next:=null;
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
    'retryOf', v_execution.retry_of, 'outcome',v_execution.outcome,
    'resumeAt', rt.resume_at, 'cancelRequested',rt.cancel_requested_at is not null,
    'edges', coalesce(v.graph,rt.test_snapshot)->'edges',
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
      from jsonb_array_elements(coalesce(v.graph,rt.test_snapshot) -> 'nodes') with ordinality as t(n, ord)
    ), '[]'::jsonb),
    'trigger', (
      select p.trigger from private.execution_payloads p
      where v_workspace.store_payloads and private.member_role(v_execution.workspace_id)<>'viewer' and p.execution_id = v_execution.id and (p.expires_at is null or p.expires_at > now())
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
      left join private.step_details d on d.attempt_id = a.id and private.member_role(v_execution.workspace_id)<>'viewer'
      where a.execution_id = v_execution.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.workflows w
  left join public.workflow_versions v on v.id = v_execution.version_id
  left join private.execution_runtime rt on rt.execution_id=v_execution.id
  where w.id = v_execution.workflow_id;

  return v_result;
end;
$$;
