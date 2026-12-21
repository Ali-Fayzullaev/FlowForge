begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(9);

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

\set ws 'b1111111-1111-1111-1111-111111111111'
select public.api_credential(:'actor',:'ws','create','{"name":"demo","provider":"telegram","secret":"synthetic-value"}') as meta \gset
select ok(position('synthetic-value' in :'meta')=0,'A17 no secret in response');
select :'meta'::jsonb->>'id' as cid \gset
select throws_ok(format($$ select public.api_credential('a3333333-3333-3333-3333-333333333333',%L,'check',%L) $$,:'ws',jsonb_build_object('id',:'cid')),'P0002','NOT_FOUND','A02 cross tenant');
select pg_temp.login_as('a3333333-3333-3333-3333-333333333333');
select is((select count(*) from public.credentials where id=:'cid'),0::bigint,'RLS hides connection');
select throws_ok($$ select * from private.credential_bindings $$,'42501',null,'private binding not readable');
reset role;
select public.api_create_workflow(:'actor',:'ws','Notify',
 jsonb_set(:'graph'::jsonb,'{nodes,1}',jsonb_build_object('id','log','type','telegram','config',jsonb_build_object('credentialId',:'cid'))))->>'id' as wf \gset
select throws_ok(format($$select public.api_credential(%L,%L,'delete',%L)$$,:'actor',:'ws',jsonb_build_object('id',:'cid')),'CONFLICT','Cannot delete bound credential');
select public.api_publish_workflow(:'actor',:'wf',1);
select public.api_set_workflow_state(:'actor',:'wf','activate');
select public.api_start_execution(:'actor',:'wf','{}','send-0001')->>'executionId' as ex \gset
select public.runner_claim_batch(repeat('k',40),1)->0 as job \gset
select public.runner_finish_step((:'job'::jsonb->>'attemptId')::uuid,(:'job'::jsonb->>'leaseToken')::uuid,
 (:'job'::jsonb->>'messageId')::bigint,'{"status":"succeeded","nextNodeId":"log","output":{}}');
select public.runner_claim_batch(repeat('k',40),1)->0 as job \gset
select ok(public.runner_credential((:'job'::jsonb->>'attemptId')::uuid,gen_random_uuid()) is null,'bad lease');
select ok(public.runner_credential((:'job'::jsonb->>'attemptId')::uuid,(:'job'::jsonb->>'leaseToken')::uuid)='synthetic-value','credential available only to claimed step');
update private.execution_runtime set lease_until=now()-interval '1 second' where execution_id=:'ex';
update pgmq.q_workflow_steps set vt=now()-interval '1 second' where message->>'executionId'=:'ex';
select is(jsonb_array_length(public.runner_claim_batch(repeat('k',40),1)),0,'A13 no second delivery');
select is((select status::text from public.executions where id=:'ex'),'uncertain','A13 external outcome unknown');
select * from finish();
rollback;
