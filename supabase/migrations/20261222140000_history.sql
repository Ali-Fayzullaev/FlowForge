-- Новые сроки очистки не удаляют записи, существовавшие до обновления.
create table private.history_policy(singleton boolean primary key default true check(singleton), installed_at timestamptz not null default now());
insert into private.history_policy default values;
alter table private.history_policy enable row level security;
revoke all on private.history_policy from public,authenticated,anon;
create index executions_status_created on public.executions(workspace_id,status,created_at desc,id desc);
create index executions_source_created on public.executions(workspace_id,source,created_at desc,id desc);
alter publication supabase_realtime add table public.executions,public.step_attempts;

create policy recent_executions on public.executions as restrictive for select to authenticated
using(finished_at is null or created_at>now()-make_interval(days=>(select retention_days from public.workspaces where id=executions.workspace_id)));
create policy recent_attempts on public.step_attempts as restrictive for select to authenticated
using(exists(select 1 from public.executions e where e.id=step_attempts.execution_id));

create function private.expire_history(at_time timestamptz default now())
returns void language plpgsql security definer set search_path='' as $$
declare since timestamptz:=(select installed_at from private.history_policy);
begin
 delete from private.execution_payloads p using public.executions e
 where p.execution_id=e.id and e.finished_at is not null and p.expires_at<=at_time and e.created_at>=since;
 delete from private.event_keys k using public.executions e where k.execution_id=e.id and e.finished_at is not null
 and e.created_at>=since and k.expires_at<=at_time;
 delete from public.executions e using public.workspaces w where e.workspace_id=w.id and e.finished_at is not null
 and e.created_at>=since and e.created_at<=at_time-make_interval(days=>w.retention_days);
 delete from private.audit_log where created_at>=since and created_at<at_time-interval '30 days';
end;
$$;
revoke all on function private.expire_history(timestamptz) from public,anon,authenticated;
select cron.schedule('flowforge-history','*/15 * * * *','select private.expire_history()');

create function public.dashboard_stats(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_member(p_workspace_id) then perform private.raise_app_error('NOT_FOUND','Пространство недоступно.','P0002');end if;
 return (with recent as (
 select count(*) as runs,count(*) filter(where status='failed') as failed,
 count(*) filter(where status='uncertain') as uncertain,count(*) filter(where status='succeeded') as succeeded
 from public.executions where workspace_id=p_workspace_id and created_at>now()-interval '24 hours' and mode='production'
 ),pending as (
 select count(*) filter(where status='waiting') waiting, count(*) filter(where status='queued') queued,
 floor(extract(epoch from now()-min(created_at) filter(where status='queued'))) as age
 from public.executions where workspace_id=p_workspace_id and status in ('queued','waiting')
 )
 select jsonb_build_object('runs',runs,'failed',failed,'uncertain',uncertain,
 'rate',round(succeeded*100.0/nullif(failed+uncertain+succeeded,0),1),'waiting',waiting,'queued',queued,'age',age,
 'scheduler',(select max(d.end_time) from cron.job_run_details d join cron.job j using(jobid)
 where j.jobname='flowforge-schedules' and d.status='succeeded')) from recent,pending);
end;
$$;
revoke all on function public.dashboard_stats(uuid) from public,anon;
grant execute on function public.dashboard_stats(uuid) to authenticated;

-- Удаляем содержимое тестового снимка в режиме метаданных после завершения.
create function private.clear_test_content() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.finished_at is not null and old.finished_at is null and
 not (select store_payloads from public.workspaces where id=new.workspace_id) then
   update private.execution_runtime set test_snapshot=jsonb_set(test_snapshot,'{nodes}',(
     select jsonb_agg(n-'config') from jsonb_array_elements(test_snapshot->'nodes') n))
   where execution_id=new.id and test_snapshot is not null;
   delete from private.step_details where execution_id=new.id;
 end if;
 return new;
end;
$$;
revoke all on function private.clear_test_content() from public,anon,authenticated;
create trigger clear_test_content after update of finished_at on public.executions for each row execute function private.clear_test_content();

create function private.safe_json(v jsonb, depth int default 0)
returns jsonb language plpgsql immutable set search_path='' as $$
begin
 if depth>32 then return 'null'; end if;
 if jsonb_typeof(v)='object' then
   return coalesce((select jsonb_object_agg(k,case when k~*'(password|secret|token|authorization|cookie|api[_-]?key|private[_-]?key)' then '"[скрыто]"'::jsonb else private.safe_json(x,depth+1) end) from jsonb_each(v) t(k,x)),'{}');
 elsif jsonb_typeof(v)='array' then
   return coalesce((select jsonb_agg(private.safe_json(x,depth+1) order by i) from jsonb_array_elements(v) with ordinality t(x,i)),'[]');
 end if;
 return v;
end;
$$;
create function private.mask_step() returns trigger language plpgsql set search_path='' as $$
begin
 new.input:=private.safe_json(new.input);
 new.output:=private.safe_json(new.output);
 new.note:=private.safe_json(new.note);
 return new;
end;
$$;
create trigger mask_step before insert on private.step_details for each row execute function private.mask_step();
revoke all on function private.safe_json(jsonb,int),private.mask_step() from public,anon,authenticated;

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
  if v_execution.finished_at is not null and v_execution.created_at < now() - make_interval(days => v_workspace.retention_days) then
    perform private.raise_app_error('NOT_FOUND', 'Запуск удалён по сроку хранения.', 'P0002');
  end if;

  select jsonb_build_object(
    'id', v_execution.id,
    'workflowId', v_execution.workflow_id,
    'retryOf', v_execution.retry_of, 'outcome',v_execution.outcome,
    'resumeAt', rt.resume_at, 'cancelRequested',rt.cancel_requested_at is not null,
    'liveTest',rt.live_test,'edges', coalesce(v.graph,rt.test_snapshot)->'edges',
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
      select jsonb_agg(jsonb_build_object('id', n ->> 'id', 'type', n ->> 'type','position',n->'position', 'name', n ->> 'name') order by ord)
      from jsonb_array_elements(coalesce(v.graph,rt.test_snapshot) -> 'nodes') with ordinality as t(n, ord)
    ), '[]'::jsonb),
    'trigger', (
      select private.safe_json(p.trigger) from private.execution_payloads p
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
      left join private.step_details d on d.attempt_id = a.id and v_workspace.store_payloads and private.member_role(v_execution.workspace_id)<>'viewer'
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
