create table public.credentials (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces on delete cascade,
 provider text not null check(provider in ('github','telegram')),
 name text not null check(char_length(name) between 1 and 80),
 enabled boolean not null default true, last_checked_at timestamptz,
 unique(workspace_id,id), unique(workspace_id,name)
);
create table private.credential_bindings(
 credential_id uuid primary key references public.credentials on delete cascade,
 vault_secret_id uuid unique not null references vault.secrets
);
alter table public.credentials enable row level security;
alter table private.credential_bindings enable row level security;
create policy credentials_read on public.credentials for select to authenticated using(private.is_member(workspace_id));
revoke all on public.credentials,private.credential_bindings from public,anon,authenticated;
grant select on public.credentials to authenticated;
grant select on public.credentials to service_role;

create function private.dependencies(c public.credentials)
returns setof text language sql stable set search_path='' as $$
 select distinct w.name from public.workflows w left join public.workflow_versions v on v.id=w.published_version_id
 where w.workspace_id=c.workspace_id and (
 w.draft_graph->'nodes' @> jsonb_build_array(jsonb_build_object('config',jsonb_build_object('credentialId',c.id))) or
 v.graph->'nodes' @> jsonb_build_array(jsonb_build_object('config',jsonb_build_object('credentialId',c.id))) or
 exists (select 1 from public.executions e join public.workflow_versions x on x.id=e.version_id
 where e.workflow_id=w.id and e.finished_at is null and
 x.graph->'nodes' @> jsonb_build_array(jsonb_build_object('config',jsonb_build_object('credentialId',c.id)))));
$$;

create function public.api_credential(p_actor_id uuid,p_workspace_id uuid,p_action text,p_params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.credentials; ref uuid; deps jsonb; token text:=p_params->>'secret';
begin
 perform private.require_actor_role(p_actor_id,p_workspace_id,array['owner','admin']::public.workspace_role[]);
 if p_action='create' then
   if nullif(token,'') is null then perform private.raise_app_error('VALIDATION_FAILED','Введите секрет.'); end if;
   insert into public.credentials(workspace_id,provider,name) values(p_workspace_id,p_params->>'provider',p_params->>'name') returning * into c;
   insert into private.credential_bindings values(c.id,vault.create_secret(token));
 else
   select * into c from public.credentials where id=(p_params->>'id')::uuid and workspace_id=p_workspace_id for update;
   if not found then perform private.raise_app_error('NOT_FOUND','Подключение недоступно.'); end if;
   select vault_secret_id into ref from private.credential_bindings where credential_id=c.id;
   case p_action
   when 'check' then
     if not c.enabled then perform private.raise_app_error('CONFLICT','Подключение отключено.'); end if;
     return jsonb_build_object('provider',c.provider,'value',(select decrypted_secret from vault.decrypted_secrets where id=ref));
   when 'checked' then
     update public.credentials set last_checked_at=now() where id=c.id returning * into c;
   when 'dependencies' then
     return jsonb_build_object('workflows',coalesce((select jsonb_agg(d) from private.dependencies(c) d),'[]'::jsonb));
   when 'update' then
     if token is not null then perform vault.update_secret(ref,token); end if;
     update public.credentials set name=coalesce(p_params->>'name',name),enabled=coalesce((p_params->>'enabled')::boolean,enabled),
     last_checked_at=case when token is null then last_checked_at end where id=c.id returning * into c;
   when 'delete' then
     if exists(select 1 from private.dependencies(c)) then perform private.raise_app_error('CONFLICT','Сначала отвяжите подключение от процессов.'); end if;
     delete from public.credentials where id=c.id;
     delete from vault.secrets where id=ref;
   else perform private.raise_app_error('VALIDATION_FAILED','Неизвестное действие.');
   end case;
 end if;
 perform private.audit(c.workspace_id,p_actor_id,'credential.'||p_action,'credential',c.id::text,'{}');
 return to_jsonb(c);
exception when unique_violation then perform private.raise_app_error('CONFLICT','Название занято.');
end;
$$;
revoke all on function public.api_credential(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.api_credential(uuid,uuid,text,jsonb) to service_role;

create function private.check_connections() returns trigger language plpgsql security definer set search_path='' as $$
declare graph_data jsonb; node jsonb; c public.credentials;
begin
 if tg_table_name='workflow_versions' then graph_data:=new.graph;
 elsif tg_table_name='workflows' then graph_data:=new.draft_graph;
 else
   if new.mode='test' then return new; end if;
   select graph into graph_data from public.workflow_versions where id=new.version_id;
 end if;
 for node in select n from jsonb_array_elements(graph_data->'nodes') n where n->>'type' in ('http','telegram') loop
   if node#>>'{config,service}'='receiver' and node->>'type'='http' then continue; end if;
   if tg_table_name='workflows' and nullif(node#>>'{config,credentialId}','') is null then continue; end if;
   select * into c from public.credentials where workspace_id=new.workspace_id and id::text=node#>>'{config,credentialId}'
     and provider=case when node->>'type'='http' then 'github' else 'telegram' end for share;
   if not found or (tg_table_name<>'workflows' and not c.enabled) then
     perform private.raise_app_error('CONFLICT','Выберите доступное подключение.');
   end if;
 end loop;
 return new;
end;
$$;
create trigger version_connections before insert on public.workflow_versions for each row execute function private.check_connections();
create trigger execution_connections before insert on public.executions for each row execute function private.check_connections();
create trigger draft_connections before insert or update of draft_graph on public.workflows for each row execute function private.check_connections();

create function public.runner_credential(p_attempt uuid,p_lease uuid)
returns text language sql security definer set search_path='' as $$
 select s.decrypted_secret from private.execution_runtime r join public.executions e on e.id=r.execution_id
 join public.workflow_versions v on v.id=e.version_id
 join public.credentials c on c.workspace_id=e.workspace_id and c.id::text=private.graph_node(v.graph,r.current_node_id)#>>'{config,credentialId}'
 join private.credential_bindings b on b.credential_id=c.id join vault.decrypted_secrets s on s.id=b.vault_secret_id
 where r.current_attempt_id=p_attempt and r.lease_token=p_lease and r.lease_until>now()
 and e.mode='production' and e.status='running' and c.enabled and r.cancel_requested_at is null;
$$;
revoke all on function public.runner_credential(uuid,uuid) from public,anon,authenticated;
grant execute on function public.runner_credential(uuid,uuid) to service_role;
revoke all on function private.dependencies(public.credentials),private.check_connections() from public,anon,authenticated;

alter table public.step_attempts add column unsafe boolean not null default false;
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
      if exists (select 1 from public.step_attempts where id=r.current_attempt_id and unsafe) then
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

    if v_node->>'type' in ('http','telegram') and v_execution.mode='production' then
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
      v_execution.mode='production' and (v_node->>'type'='telegram' or (v_node->>'type'='http' and v_node#>>'{config,method}'='POST'))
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

  if v_status not in ('succeeded', 'failed','uncertain') then
    perform private.raise_app_error('VALIDATION_FAILED', 'Неизвестный итог шага.');
  end if;

  select w.store_payloads into v_store from public.workspaces w where w.id = v_attempt.workspace_id;

  update public.step_attempts
  set status = v_status::public.attempt_status,
      port = case when v_status = 'succeeded' then p_result ->> 'port' end,
      error_code = case when v_status in ('failed','uncertain') then coalesce(v_error_code, 'STEP_FAILED') end,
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

  if v_status='uncertain' then
    perform private.finalize_execution(v_attempt.execution_id,'uncertain',v_error_code);
    return jsonb_build_object('accepted',true,'final',true,'status','uncertain');
  end if;
  if v_runtime.cancel_requested_at is not null then
    perform private.finalize_execution(v_attempt.execution_id,'cancelled',null);
    return jsonb_build_object('accepted',true,'final',true,'status','cancelled');
  end if;
  if v_runtime.deadline_at<=clock_timestamp() then
    perform private.finalize_execution(v_attempt.execution_id,'failed','EXECUTION_TIMEOUT');
    return jsonb_build_object('accepted',true,'final',true,'status','failed');
  end if;
  if v_status='failed' and v_attempt.node_type='http' and not v_attempt.unsafe and v_attempt.attempt_no<3
    and (p_result->>'retryable')::boolean is true then
    update private.execution_runtime set
      resume_at=now()+make_interval(secs=>greatest(case when v_attempt.attempt_no=1 then 5 else 20 end,
        least(7200,coalesce((p_result->>'retryAfter')::int,0)))),
      resume_node_id=v_attempt.node_id,current_attempt_id=null,lease_token=null,lease_until=null
    where execution_id=v_attempt.execution_id;
    update public.executions set status='waiting' where id=v_attempt.execution_id;
    return jsonb_build_object('accepted',true,'final',false,'status','waiting');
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
