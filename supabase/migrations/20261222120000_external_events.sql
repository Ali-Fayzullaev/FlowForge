-- Один адрес и одно расписание на процесс. Публичные таблицы не содержат секретов.
create table private.webhooks (
 workflow_id uuid primary key references public.workflows on delete cascade,
 public_id uuid unique not null default gen_random_uuid(),
 secret_hash bytea not null
);
create table private.schedules (
 workflow_id uuid primary key references public.workflows on delete cascade,
 config jsonb not null, next_run_at timestamptz not null
);
create index schedules_due on private.schedules(next_run_at);
create table private.hook_windows (
 bucket text primary key, since timestamptz not null default now(), hits integer not null default 1
);
alter table private.webhooks enable row level security;
alter table private.schedules enable row level security;
alter table private.hook_windows enable row level security;
revoke all on private.webhooks,private.schedules,private.hook_windows from public,anon,authenticated;

-- Для каждой местной даты перебираем смещения по обе стороны перехода.
-- Обратное преобразование отсеивает пропуски. min оставляет первое вхождение.
create function private.fire_times(cfg jsonb, anchor_at timestamptz, backwards boolean default false)
returns setof timestamptz language sql stable set search_path='' as $$
 with dates as (
   select (anchor_at at time zone (cfg->>'timezone'))::date + d + (cfg->>'time')::time as wall,
          cfg->>'timezone' as zone
   from generate_series(case when backwards then -15 else 0 end,case when backwards then 0 else 30 end) d
 ), candidates as (
   select wall,zone, (wall + h * interval '24 hours') at time zone zone - h*interval '24 hours' as instant
   from dates cross join generate_series(-1,1) h
   where cfg->'weekdays' @> to_jsonb(extract(isodow from wall)::int)
 ), firsts as (
   select min(instant) as fire from candidates where instant at time zone zone=wall group by wall
 )
 select fire from firsts where case when backwards then fire<=anchor_at else fire>anchor_at end
 order by case when backwards then -extract(epoch from fire) else extract(epoch from fire) end limit 3;
$$;

create function public.api_schedule_preview(p_config jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_agg(t) from private.fire_times(p_config,now()) t;
$$;
revoke all on function public.api_schedule_preview(jsonb) from public,anon,authenticated;
grant execute on function public.api_schedule_preview(jsonb) to service_role;

create function private.sync_events(w public.workflows,rotate boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg jsonb;
 next_at timestamptz;
 hook_id uuid;
 secret text;
begin
 if w.trigger_type is distinct from 'webhook' then
   delete from private.webhooks where workflow_id=w.id;
 end if;
 if w.is_active and w.trigger_type='schedule' then
   select private.graph_trigger(graph)->'config' into cfg from public.workflow_versions where id=w.published_version_id;
   select t into next_at from private.fire_times(cfg,now()) t limit 1;
   if next_at is null then perform private.raise_app_error('INVALID_GRAPH','Проверьте расписание.'); end if;
   insert into private.schedules values (w.id,cfg,next_at)
   on conflict(workflow_id) do update set config=excluded.config,next_run_at=excluded.next_run_at
   where private.schedules.config<>excluded.config;
 else
   delete from private.schedules where workflow_id=w.id;
 end if;
 if w.is_active and w.trigger_type='webhook' then
   select public_id into hook_id from private.webhooks where workflow_id=w.id;
   if hook_id is null or rotate then
     secret:=encode(extensions.gen_random_bytes(32),'hex');
     insert into private.webhooks(workflow_id,secret_hash) values(w.id,extensions.digest(secret,'sha256'))
     on conflict(workflow_id) do update set secret_hash=excluded.secret_hash returning public_id into hook_id;
   end if;
   return jsonb_strip_nulls(jsonb_build_object('publicId',hook_id,'secret',secret));
 end if;
 return '{}';
end;
$$;

create function public.api_rotate_hook(p_actor_id uuid,p_workflow_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.workflows;
begin
 select * into w from public.workflows where id=p_workflow_id for update;
 perform private.require_actor_role(p_actor_id,w.workspace_id,array['owner']::public.workspace_role[]);
 if not w.is_active or w.trigger_type<>'webhook' then perform private.raise_app_error('CONFLICT','Включите Webhook.'); end if;
 perform private.audit(w.workspace_id,p_actor_id,'webhook.rotate','workflow',w.id::text,'{}');
 return private.sync_events(w,true);
end;
$$;
revoke all on function public.api_rotate_hook(uuid,uuid) from public,anon,authenticated;
grant execute on function public.api_rotate_hook(uuid,uuid) to service_role;

-- Сохраняем исходные проверки публикации и роли внутри той же транзакции.
alter function public.api_publish_workflow(uuid,uuid,integer) set schema private;
alter function public.api_set_workflow_state(uuid,uuid,text) set schema private;
revoke all on function private.api_publish_workflow(uuid,uuid,integer),private.api_set_workflow_state(uuid,uuid,text) from service_role,public,anon,authenticated;
create function public.api_publish_workflow(p_actor_id uuid,p_workflow_id uuid,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; w public.workflows;
begin
 result:=private.api_publish_workflow(p_actor_id,p_workflow_id,p_expected_revision);
 select * into w from public.workflows where id=p_workflow_id;
 return result||private.sync_events(w);
end;
$$;
create function public.api_set_workflow_state(p_actor_id uuid,p_workflow_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; w public.workflows;
begin
 result:=private.api_set_workflow_state(p_actor_id,p_workflow_id,p_action);
 select * into w from public.workflows where id=p_workflow_id;
 return result||private.sync_events(w);
end;
$$;
revoke all on function public.api_publish_workflow(uuid,uuid,integer),public.api_set_workflow_state(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.api_publish_workflow(uuid,uuid,integer),public.api_set_workflow_state(uuid,uuid,text) to service_role;

create function private.accept_event(w public.workflows, event_scope text, event_id text, body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ex uuid;
 first_id text;
 existing private.event_keys;
 fp text:=private.json_fingerprint(body);
begin
 delete from private.event_keys where scope=event_scope and event_key=event_id and expires_at<=now();
 select * into existing from private.event_keys where scope=event_scope and event_key=event_id;
 if found then
   if fp<>existing.payload_fingerprint then return '{"error":"IDEMPOTENCY_CONFLICT"}'; end if;
   return jsonb_build_object('executionId',existing.execution_id,'duplicate',true);
 end if;
 select private.graph_trigger(graph)->>'id' into first_id from public.workflow_versions where id=w.published_version_id;
 insert into public.executions(workspace_id,workflow_id,version_id,source,current_node_id)
 values(w.workspace_id,w.id,w.published_version_id,w.trigger_type::text::public.execution_source,first_id) returning id into ex;
 insert into private.execution_runtime(execution_id,workspace_id,current_node_id,deadline_at)
 values(ex,w.workspace_id,first_id,now()+interval '2 hours');
 insert into private.execution_payloads(execution_id,trigger) values(ex,body);
 insert into private.event_keys(scope,event_key,payload_fingerprint,execution_id,expires_at)
 values(event_scope,event_id,fp,ex,now()+interval '24 hours');
 perform private.enqueue_step(ex,first_id,1);
 perform private.dispatch_runner();
 return jsonb_build_object('executionId',ex,'duplicate',false);
end;
$$;

create function private.hit(bucket_id text) returns int language sql volatile set search_path='' as $$
 insert into private.hook_windows as win(bucket) values(bucket_id)
 on conflict(bucket) do update set
   since=case when win.since<=now()-interval '1 minute' then now() else win.since end,
   hits=case when win.since<=now()-interval '1 minute' then 1 else win.hits+1 end
 returning hits;
$$;
create function public.hook_accept(p_public_id uuid,p_secret_hash text,p_source_hash text,p_key text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.workflows; h private.webhooks;
begin
 if private.hit('ip:'||p_source_hash)>240 then return '{"error":"RATE_LIMITED"}'; end if;
 select wf.* into w from public.workflows wf join private.webhooks wh on wh.workflow_id=wf.id
 where wh.public_id=p_public_id and wf.is_active and wf.trigger_type='webhook' for share of wf;
 if w.id is null then return '{"error":"NOT_FOUND"}'; end if;
 if private.hit('hook:'||p_public_id)>60 then return '{"error":"RATE_LIMITED"}'; end if;
 select * into h from private.webhooks where workflow_id=w.id and public_id=p_public_id for update;
 if h.secret_hash is distinct from decode(p_secret_hash,'hex') or h.workflow_id is null then return '{"error":"NOT_FOUND"}'; end if;
 if p_key is null or p_key!~'^[A-Za-z0-9_.:-]{8,128}$' or jsonb_typeof(p_body)<>'object' then return '{"error":"VALIDATION_FAILED"}'; end if;
 return private.accept_event(w,'hook:'||p_public_id,p_key,p_body);
end;
$$;
revoke all on function public.hook_accept(uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hook_accept(uuid,text,text,text,jsonb) to service_role;

create function private.tick_schedules(at_time timestamptz default now())
returns void language plpgsql security definer set search_path='' as $$
declare
 wf uuid;
 w public.workflows;
 s private.schedules;
 scheduled timestamptz;
begin
 for wf in select workflow_id from private.schedules where next_run_at<=at_time order by next_run_at limit 200 loop
   select * into w from public.workflows where id=wf and is_active and trigger_type='schedule' for share skip locked;
   if not found then continue; end if;
   select * into s from private.schedules where workflow_id=wf and next_run_at<=at_time for update skip locked;
   if not found then continue; end if;
   select t into scheduled from private.fire_times(s.config,at_time,true) t limit 1;
   if scheduled>=s.next_run_at and scheduled>=at_time-interval '15 minutes' then
     perform private.accept_event(w,'schedule:'||wf,extract(epoch from scheduled)::text,
       jsonb_build_object('scheduledAt',scheduled,'triggeredAt',at_time,'timezone',s.config->>'timezone'));
   else
     perform private.audit(w.workspace_id,null,'schedule.missed','workflow',wf::text,jsonb_build_object('scheduledAt',scheduled));
   end if;
   update private.schedules set next_run_at=(select t from private.fire_times(s.config,at_time) t limit 1) where workflow_id=wf;
 end loop;
 delete from private.hook_windows where since<now()-interval '2 minutes';
end;
$$;
revoke all on function private.fire_times(jsonb,timestamptz,boolean), private.sync_events(public.workflows,boolean), private.accept_event(public.workflows,text,text,jsonb), private.hit(text), private.tick_schedules(timestamptz) from public,anon,authenticated;
select cron.schedule('flowforge-schedules','* * * * *','select private.tick_schedules()');
