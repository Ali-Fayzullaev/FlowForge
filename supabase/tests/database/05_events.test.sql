begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(17);

-- ---------------------------------------------------------------- данные
select pg_temp.create_user('a1111111-1111-1111-1111-111111111111', 'owner@flowforge.test');
select pg_temp.create_user('a2222222-2222-2222-2222-222222222222', 'viewer@flowforge.test');
select pg_temp.create_user('a3333333-3333-3333-3333-333333333333', 'stranger@flowforge.test');

insert into public.workspaces (id, name) values
  ('b1111111-1111-1111-1111-111111111111', 'Пространство A'),
  ('b2222222-2222-2222-2222-222222222222', 'Пространство B');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('b1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'owner'),
  ('b1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'viewer'),
  ('b2222222-2222-2222-2222-222222222222', 'a3333333-3333-3333-3333-333333333333', 'owner');

-- Тест не зависит от сообщений, оставшихся от локальной разработки.
delete from pgmq.q_workflow_steps;

\set graph '{"schemaVersion":1,"nodes":[{"id":"start","type":"manual","version":1,"position":{"x":0,"y":0},"config":{}},{"id":"log","type":"log","version":1,"position":{"x":280,"y":0},"config":{"message":"Заявка {{input.id}}"}}],"edges":[{"id":"e1","from":"start","port":"next","to":"log"}]}'


\set actor 'a1111111-1111-1111-1111-111111111111'
select public.admin_configure_runner('http://runner.invalid/functions/v1/runner',repeat('k',40));

select is((select t from private.fire_times('{"time":"02:30","timezone":"Europe/Berlin","weekdays":[7]}','2026-03-28T00:00Z') t limit 1),'2026-04-05T00:30Z'::timestamptz,'A11 skip missing local time');
select is((select t from private.fire_times('{"time":"02:30","timezone":"Europe/Berlin","weekdays":[7]}','2026-10-24T00:00Z') t limit 1),'2026-10-25T00:30Z'::timestamptz,'A11 first occurrence');
select is((select t from private.fire_times('{"time":"02:30","timezone":"Europe/Berlin","weekdays":[7]}','2026-10-25T00:31Z') t limit 1),'2026-11-01T01:30Z'::timestamptz,'A11 never repeat fold');
select public.api_create_workflow(:'actor','b1111111-1111-1111-1111-111111111111','Schedule',
 jsonb_set(:'graph'::jsonb,'{nodes,0}','{"id":"start","type":"schedule","config":{"time":"09:00","timezone":"Asia/Almaty","weekdays":[1,2,3,4,5,6,7]}}'))->>'id' as wf \gset
select public.api_publish_workflow(:'actor',:'wf',1);
select public.api_set_workflow_state(:'actor',:'wf','activate');
select next_run_at as due from private.schedules where workflow_id=:'wf' \gset
select private.tick_schedules(:'due'::timestamptz+interval '5 minutes');
select private.tick_schedules(:'due'::timestamptz+interval '6 minutes');
select is((select count(*) from public.executions where workflow_id=:'wf'),1::bigint,'A10 single run after 5 min outage');
select private.tick_schedules(:'due'::timestamptz+interval '25 hours');
select is((select count(*) from public.executions where workflow_id=:'wf'),1::bigint,'A11 skip stale run after 60 minutes');
select public.api_set_workflow_state(:'actor',:'wf','deactivate');
select is((select count(*) from private.schedules where workflow_id=:'wf'),0::bigint,'no inactive schedule');
select public.api_create_workflow(:'actor','b1111111-1111-1111-1111-111111111111','Hook',
 jsonb_set(:'graph'::jsonb,'{nodes,0,type}','"webhook"'))->>'id' as wf \gset
select public.api_publish_workflow(:'actor',:'wf',1);
select public.api_set_workflow_state(:'actor',:'wf','activate') as response \gset
select :'response'::jsonb->>'publicId' as hook, encode(extensions.digest(:'response'::jsonb->>'secret','sha256'),'hex') as hash \gset
select is((public.hook_accept(:'hook',:'hash','src','key-0001','{"a":1}')->>'duplicate')::boolean,false,'accept');
select is(public.hook_accept(:'hook',:'hash','src','key-0001','{"a":2}')->>'error','IDEMPOTENCY_CONFLICT','mismatch');
-- Лимиты считает hook_admit в отдельной транзакции над нежурналируемой таблицей (ADR-020).
select is((select relpersistence from pg_class where oid='private.hook_windows'::regclass),'u'::"char",'rate windows skip WAL');
select is(public.hook_admit(:'hook','src'),'{}'::jsonb,'admit within limits');
select is((select hits from private.hook_windows where bucket='hook:'||:'hook'),1,'admit counts the delivery, accept does not');
update private.hook_windows set hits=60 where bucket='hook:'||:'hook';
select is(public.hook_admit(:'hook','src')->>'error','RATE_LIMITED','A22 rate limit');
update private.hook_windows set since=now()-interval '61 seconds' where bucket='hook:'||:'hook';
select is(public.hook_admit(:'hook','src'),'{}'::jsonb,'A22 admits after reset');
select ok(public.hook_accept(:'hook',:'hash','src','key-0002','{}')?'executionId','A22 accepts after reset');
select is(public.hook_admit('00000000-0000-0000-0000-000000000000','src')->>'error','NOT_FOUND','unknown address is not revealed');
update private.hook_windows set hits=240 where bucket='ip:src';
select is(public.hook_admit(:'hook','src')->>'error','RATE_LIMITED','source limit before lookup');
select public.api_rotate_hook(:'actor',:'wf');
select is(public.hook_accept(:'hook',:'hash','src','key-0003','{}')->>'error','NOT_FOUND','A09 previous secret rejected');
select * from finish();
rollback;
