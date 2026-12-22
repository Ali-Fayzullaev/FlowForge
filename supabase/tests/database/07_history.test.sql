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

\set ws 'b1111111-1111-1111-1111-111111111111'
select public.api_publish_workflow(:'actor',:'wf',1);
select public.api_set_workflow_state(:'actor',:'wf','activate');
select public.api_start_execution(:'actor',:'wf','{"nested":{"token":"test"}}','event-0001')->>'executionId' as ex \gset
select private.finalize_execution(:'ex','succeeded',null);
select pg_temp.login_as(:'actor');
select is(public.get_execution_details(:'ex')#>>'{trigger,nested,token}','[скрыто]','A17 nested redaction');
select is(public.dashboard_stats(:'ws')->>'rate','100.0','dashboard excludes nonfinal results');
reset role;
select pg_temp.login_as('a3333333-3333-3333-3333-333333333333');
select throws_ok(format('select public.dashboard_stats(%L)',:'ws'),'P0002','NOT_FOUND','foreign dashboard');
select throws_ok(format('select public.get_execution_details(%L)',:'ex'),'P0002','NOT_FOUND','foreign execution');
reset role;
select public.api_start_execution(:'actor',:'wf','{}','event-0002')->>'executionId' as active \gset
select private.expire_history(now()+interval '25 hours');
select is((select count(*) from private.execution_payloads where execution_id=:'ex'),0::bigint,'A21 expiry');
select is((select count(*) from public.executions where id=:'ex'),1::bigint,'retain metadata');
select private.expire_history(now()+interval '8 days');
select is((select count(*) from public.executions where id=:'ex'),0::bigint,'history expiry');
select is((select count(*) from private.execution_payloads where execution_id=:'active'),1::bigint,'active retained');
update public.workspaces set store_payloads=false where id=:'ws';
select private.finalize_execution(:'active','cancelled',null);
select is((select count(*) from private.execution_payloads where execution_id=:'active'),0::bigint,'A21 metadata only');
select is((select count(*) from pg_publication_tables where pubname='supabase_realtime' and tablename in ('executions','step_attempts')),2::bigint,'realtime metadata');
select * from finish();
rollback;
