alter table private.execution_runtime add column live_test boolean not null default false;
create function private.check_live_snapshot(ws uuid,snapshot jsonb) returns void
language plpgsql set search_path='' as $$
declare node jsonb;
begin
 for node in select n from jsonb_array_elements(snapshot->'nodes') n where n->>'type' in ('http','telegram') loop
   if node->>'type'='http' and node#>>'{config,service}'='receiver' then continue; end if;
   perform 1 from public.credentials where workspace_id=ws and enabled and id::text=node#>>'{config,credentialId}'
   and provider=case when node->>'type'='http' then 'github' else 'telegram' end for share;
   if not found then perform private.raise_app_error('CONFLICT','Для реальной отправки требуется действующее подключение.'); end if;
 end loop;
end;
$$;
revoke all on function private.check_live_snapshot(uuid,jsonb) from public,anon,authenticated;

create or replace function public.runner_credential(p_attempt uuid,p_lease uuid)
returns text language sql security definer set search_path='' as $$
 select s.decrypted_secret from private.execution_runtime r join public.executions e on e.id=r.execution_id
 left join public.workflow_versions v on v.id=e.version_id
 join public.credentials c on c.workspace_id=e.workspace_id and c.id::text=private.graph_node(coalesce(v.graph,r.test_snapshot),r.current_node_id)#>>'{config,credentialId}'
 join private.credential_bindings b on b.credential_id=c.id join vault.decrypted_secrets s on s.id=b.vault_secret_id
 where r.current_attempt_id=p_attempt and r.lease_token=p_lease and r.lease_until>now()
 and (e.mode='production' or r.live_test) and e.status='running' and c.enabled and r.cancel_requested_at is null;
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
      if v_prev.unsafe then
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
        if v_prev.unsafe then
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

    if v_node->>'type' in ('http','telegram') and (v_execution.mode='production' or v_runtime.live_test) then
      perform pg_advisory_xact_lock(hashtextextended('outbound:'||v_execution.workspace_id,0));
      if (select count(*) from private.execution_runtime r join public.step_attempts a on a.id=r.current_attempt_id
          where r.workspace_id=v_execution.workspace_id and r.lease_until>now() and a.node_type in ('http','telegram'))>=4 then
        update pgmq.q_workflow_steps set vt=now()+interval '1 second' where msg_id=v_msg.msg_id;
        continue;
      end if;
    end if;
    select coalesce(max(attempt_no), 0) + 1 into v_attempt_no
    from public.step_attempts where execution_id = v_execution.id and node_id = v_runtime.current_node_id;

    insert into public.step_attempts (workspace_id, execution_id, node_id, node_type, attempt_no, seq, unsafe)
    values (
      v_execution.workspace_id, v_execution.id, v_runtime.current_node_id, v_node ->> 'type', v_attempt_no,
      v_runtime.step_index + case when v_attempt_no=1 then 1 else 0 end,
      (v_execution.mode='production' or v_runtime.live_test) and (v_node->>'type'='telegram' or (v_node->>'type'='http' and v_node#>>'{config,method}'='POST'))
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
      'outputs', v_payload.fixtures || v_payload.outputs, 'mode', v_execution.mode, 'live', v_runtime.live_test, 'attemptNo', v_attempt_no,
      'deadlineAt', v_runtime.deadline_at
    ));
  end loop;

  return v_jobs;
end;
$$;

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
  v_live boolean := false;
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
    v_live := coalesce((p_request->>'live')::boolean,false);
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
    select test_snapshot,live_test into v_snapshot,v_live from private.execution_runtime where execution_id=v_old.id;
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
  if v_live then
    perform private.check_live_snapshot(v_wf.workspace_id,v_snapshot);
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

  insert into private.execution_runtime (execution_id, workspace_id, current_node_id, deadline_at, test_snapshot, live_test)
  values (v_execution_id, v_wf.workspace_id, v_start, now() + interval '2 hours', v_snapshot,v_live);

  insert into private.execution_payloads (execution_id, trigger, fixtures) values (v_execution_id, p_input, v_fixtures);

  insert into private.event_keys (scope, event_key, payload_fingerprint, execution_id, expires_at)
  values (v_scope, p_idempotency_key, v_fingerprint, v_execution_id, now() + interval '24 hours');

  perform private.enqueue_step(v_execution_id, v_trigger ->> 'id', 1);
  perform private.dispatch_runner();

  return jsonb_build_object('executionId', v_execution_id, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
