begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(10);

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
select public.api_create_workflow(:'actor','b1111111-1111-1111-1111-111111111111','Test',:'graph')->>'id' as wf \gset
select public.api_submit_execution(:'actor',:'wf','{"a":1}','test-0001','{"source":"test","expectedRevision":1,"nodeId":"log","fixtures":{"start":{"a":1}}}')->>'executionId' as ex \gset
select is((select current_node_id from public.executions where id=:'ex'),'log','isolated test starts with selected node');
select is((select jsonb_array_length(test_snapshot->'nodes') from private.execution_runtime where execution_id=:'ex'),1,'snapshot contains one step');
select throws_ok(format($$select public.api_cancel_execution('a3333333-3333-3333-3333-333333333333',%L)$$,:'ex'),'P0002','NOT_FOUND','other workspace cannot cancel');
select public.runner_claim_batch(repeat('k',40),1)->0 as job \gset
select is(:'job'::jsonb#>>'{outputs,start,a}','1','fixtures available to runner');
select is(public.api_cancel_execution(:'actor',:'ex')->>'status','running','running action receives cancel request');
select is(public.runner_finish_step((:'job'::jsonb->>'attemptId')::uuid,(:'job'::jsonb->>'leaseToken')::uuid,
 (:'job'::jsonb->>'messageId')::bigint,'{"status":"succeeded","nextNodeId":"log"}')->>'status','cancelled','no next job after cancellation');
select public.api_submit_execution(:'actor',:'wf','{}','test-0002',jsonb_build_object('source','retry','retryOf',:'ex'))->>'executionId' as copy \gset
select is((select retry_of from public.executions where id=:'copy'),:'ex'::uuid,'retry links to original');
select is((select trigger->>'a' from private.execution_payloads where execution_id=:'copy'),'1','retry preserves input');
update private.execution_runtime set deadline_at=now()-interval '1 second' where execution_id=:'copy';
select private.resume_due();
select is((select error_code from public.executions where id=:'copy'),'EXECUTION_TIMEOUT','two-hour deadline enforced');
update private.execution_payloads set expires_at=now() where execution_id=:'ex';
select throws_ok(format($$select public.api_submit_execution(%L,%L,'{}','test-0003',%L)$$,:'actor',:'wf',jsonb_build_object('source','retry','retryOf',:'ex')),'CONFLICT','expired retry refused');
select * from finish();
rollback;
