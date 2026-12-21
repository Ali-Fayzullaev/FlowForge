-- Этап 2: процессы, публикация, запуск, очередь и runner (A03, A06, A08, A09 — базовая часть).
begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(45);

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

-- ---------------------------------------------------------------- структура
select is(
  (select count(*)::int from pg_tables where schemaname in ('public', 'private') and not rowsecurity),
  0,
  'RLS включён на всех таблицах public и private'
);
select is(
  (select count(*)::int from pgmq.meta where queue_name = 'workflow_steps'),
  1,
  'очередь workflow_steps создана'
);
select is(
  (select count(*)::int from cron.job where jobname = 'flowforge-dispatch-runner' and schedule = '5 seconds'),
  1,
  'Cron вызывает dispatch_runner каждые 5 секунд'
);

-- ---------------------------------------------------------------- права на команды
select pg_temp.login_as('a1111111-1111-1111-1111-111111111111');
select throws_ok(
  format($$ select public.api_create_workflow('a1111111-1111-1111-1111-111111111111', 'b1111111-1111-1111-1111-111111111111', 'x', %L) $$, :'graph'),
  '42501', null,
  'authenticated не вызывает api_* напрямую'
);
select throws_ok(
  $$ select public.runner_claim_batch('x', 1) $$,
  '42501', null,
  'authenticated не вызывает runner_claim_batch'
);
reset role;

set local role service_role;
select throws_ok(
  format($$ select public.api_create_workflow('a2222222-2222-2222-2222-222222222222', 'b1111111-1111-1111-1111-111111111111', 'x', %L) $$, :'graph'),
  '42501', 'FORBIDDEN',
  'наблюдатель не создаёт процессы'
);
select throws_ok(
  format($$ select public.api_create_workflow('a3333333-3333-3333-3333-333333333333', 'b1111111-1111-1111-1111-111111111111', 'x', %L) $$, :'graph'),
  'P0002', 'NOT_FOUND',
  'чужое пространство неотличимо от несуществующего'
);
select throws_ok(
  $$ select public.api_create_workflow('a1111111-1111-1111-1111-111111111111', 'b1111111-1111-1111-1111-111111111111', '  ', '{}') $$,
  'P0001', 'VALIDATION_FAILED',
  'пустое название отклоняется'
);

select public.api_create_workflow(
  'a1111111-1111-1111-1111-111111111111', 'b1111111-1111-1111-1111-111111111111', 'Заявки', :'graph'
) ->> 'id' as wf_id \gset

select is(
  (select revision from public.workflows where id = :'wf_id'),
  1,
  'новый процесс — черновик с ревизией 1'
);

-- ---------------------------------------------------------------- публикация и состояние
select throws_ok(
  format($$ select public.api_set_workflow_state('a1111111-1111-1111-1111-111111111111', %L, 'activate') $$, :'wf_id'),
  '55000', 'CONFLICT',
  'нельзя включить процесс без публикации'
);
select throws_ok(
  format($$ select public.api_start_execution('a1111111-1111-1111-1111-111111111111', %L, '{}', 'key-00000001') $$, :'wf_id'),
  '55000', 'WORKFLOW_INACTIVE',
  'выключенный процесс не запускается'
);

select is(
  public.api_publish_workflow('a1111111-1111-1111-1111-111111111111', :'wf_id', 1) - 'versionId',
  '{"number": 1, "active": false, "duplicate": false}'::jsonb,
  'публикация создаёт версию 1'
);
select is(
  public.api_publish_workflow('a1111111-1111-1111-1111-111111111111', :'wf_id', 1) - 'versionId',
  '{"number": 1, "active": false, "duplicate": true}'::jsonb,
  'сетевой повтор публикации возвращает ту же версию'
);
select throws_ok(
  format($$ select public.api_publish_workflow('a1111111-1111-1111-1111-111111111111', %L, 7) $$, :'wf_id'),
  '40001', 'REVISION_CONFLICT',
  'устаревшая ревизия даёт конфликт'
);
select throws_ok(
  format($$ update public.workflow_versions set graph = '{}' where workflow_id = %L $$, :'wf_id'),
  '55000', 'VERSION_IMMUTABLE',
  'опубликованная версия не изменяется'
);
select is(
  (public.api_set_workflow_state('a1111111-1111-1111-1111-111111111111', :'wf_id', 'activate') ->> 'isActive')::boolean,
  true,
  'опубликованный процесс включается'
);

-- ---------------------------------------------------------------- запуск и идемпотентность
select throws_ok(
  format($$ select public.api_start_execution('a2222222-2222-2222-2222-222222222222', %L, '{}', 'key-00000001') $$, :'wf_id'),
  '42501', 'FORBIDDEN',
  'наблюдатель не запускает процессы'
);
select throws_ok(
  format($$ select public.api_start_execution('a1111111-1111-1111-1111-111111111111', %L, '[1]', 'key-00000001') $$, :'wf_id'),
  'P0001', 'VALIDATION_FAILED',
  'вход должен быть объектом'
);

select public.api_start_execution(
  'a1111111-1111-1111-1111-111111111111', :'wf_id', '{"id": "L-42", "name": "Алия"}', 'key-00000001'
) ->> 'executionId' as ex_id \gset

select is(
  public.api_start_execution('a1111111-1111-1111-1111-111111111111', :'wf_id', '{"name": "Алия", "id": "L-42"}', 'key-00000001'),
  jsonb_build_object('executionId', :'ex_id'::uuid, 'duplicate', true),
  'повтор с тем же ключом и тем же JSON возвращает прежний запуск'
);
select throws_ok(
  format($$ select public.api_start_execution('a1111111-1111-1111-1111-111111111111', %L, '{"id": "L-43"}', 'key-00000001') $$, :'wf_id'),
  '23505', 'IDEMPOTENCY_CONFLICT',
  'тот же ключ с другим JSON даёт конфликт'
);
select results_eq(
  format($$ select status::text, current_node_id from public.executions where id = %L $$, :'ex_id'),
  $$ values ('queued', 'start') $$,
  'запуск в очереди на блоке запуска'
);
reset role;
select is(
  (select count(*)::int from pgmq.q_workflow_steps where message ->> 'executionId' = :'ex_id'),
  1,
  'в очереди одно сообщение со служебными ID'
);

-- ---------------------------------------------------------------- RLS
select pg_temp.login_as('a2222222-2222-2222-2222-222222222222');
select is((select count(*)::int from public.executions), 1, 'участник видит запуски своего пространства');
select throws_ok(
  format($$ update public.executions set status = 'succeeded' where id = %L $$, :'ex_id'),
  '42501', null,
  'клиент не меняет запуски напрямую'
);
reset role;

select pg_temp.login_as('a3333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.workflows) + (select count(*)::int from public.executions),
  0,
  'чужие процессы и запуски не видны'
);
select throws_ok(
  format($$ select public.get_execution_details(%L) $$, :'ex_id'),
  'P0002', 'NOT_FOUND',
  'детали чужого запуска недоступны'
);
reset role;

-- ---------------------------------------------------------------- runner
set local role service_role;
select public.admin_configure_runner('http://runner.invalid/functions/v1/runner', repeat('k', 40));

select throws_ok(
  $$ select public.runner_claim_batch('wrong-key', 2) $$,
  '28000', 'UNAUTHENTICATED',
  'runner без верного ключа не получает задания'
);

select public.runner_claim_batch(repeat('k', 40), 2) as jobs \gset
select is(jsonb_array_length(:'jobs'::jsonb), 1, 'runner забирает одно готовое задание');

select (:'jobs'::jsonb -> 0 ->> 'attemptId') as attempt_1,
       (:'jobs'::jsonb -> 0 ->> 'leaseToken') as lease_1,
       (:'jobs'::jsonb -> 0 ->> 'messageId') as msg_1 \gset

select results_eq(
  format($$ select e.status::text, a.node_id, a.status::text from public.executions e
            join public.step_attempts a on a.execution_id = e.id where e.id = %L $$, :'ex_id'),
  $$ values ('running', 'start', 'running') $$,
  'начало попытки записано до выполнения блока'
);
select is(
  jsonb_array_length(public.runner_claim_batch(repeat('k', 40), 2)),
  0,
  'захваченное сообщение скрыто от других обработчиков'
);

select is(
  public.runner_finish_step(:'attempt_1', gen_random_uuid(), :'msg_1', '{"status": "succeeded", "port": "next"}') ->> 'reason',
  'LEASE_LOST',
  'чужой маркер аренды не может завершить шаг'
);
select is(
  public.runner_finish_step(:'attempt_1', :'lease_1', :'msg_1',
    '{"status": "succeeded", "port": "next", "output": {"id": "L-42"}, "nextNodeId": "log"}'),
  '{"accepted": true, "final": false, "status": "running"}'::jsonb,
  'шаг завершён, следующий поставлен в очередь'
);
select is(
  public.runner_finish_step(:'attempt_1', :'lease_1', :'msg_1', '{"status": "succeeded", "port": "next"}') ->> 'reason',
  'LEASE_LOST',
  'повторное завершение той же попытки отклоняется'
);

select public.runner_claim_batch(repeat('k', 40), 2) as jobs \gset
select results_eq(
  format($$ select %L::jsonb -> 0 ->> 'nodeId', %L::jsonb -> 0 -> 'outputs' -> 'start' ->> 'id' $$, :'jobs', :'jobs'),
  $$ values ('log', 'L-42') $$,
  'второй шаг получает результат первого'
);

select (:'jobs'::jsonb -> 0 ->> 'attemptId') as attempt_2,
       (:'jobs'::jsonb -> 0 ->> 'leaseToken') as lease_2,
       (:'jobs'::jsonb -> 0 ->> 'messageId') as msg_2 \gset

select is(
  public.runner_finish_step(:'attempt_2', :'lease_2', :'msg_2',
    '{"status": "succeeded", "port": "next", "output": {"id": "L-42"}, "note": {"message": "Заявка L-42"}}'),
  '{"accepted": true, "final": true, "status": "succeeded"}'::jsonb,
  'последний шаг завершает запуск'
);
select results_eq(
  format($$ select status::text, finished_at is not null from public.executions where id = %L $$, :'ex_id'),
  $$ values ('succeeded', true) $$,
  'итог и время завершения зафиксированы'
);
reset role;
select results_eq(
  format($$ select outputs, expires_at is not null from private.execution_payloads where execution_id = %L $$, :'ex_id'),
  $$ values ('{}'::jsonb, true) $$,
  'промежуточные результаты удалены, вход хранится ограниченное время'
);
select is(
  (select count(*)::int from pgmq.q_workflow_steps where message ->> 'executionId' = :'ex_id'),
  0,
  'принятые сообщения удалены из очереди'
);

-- Дубликат сообщения для завершённого запуска удаляется без исполнения.
select pgmq.send('workflow_steps', jsonb_build_object('executionId', :'ex_id', 'nodeId', 'log', 'generation', 2));
set local role service_role;
select is(jsonb_array_length(public.runner_claim_batch(repeat('k', 40), 2)), 0, 'устаревшее сообщение не исполняется');
reset role;
select is((select count(*)::int from pgmq.q_workflow_steps), 0, 'устаревшее сообщение удалено');

-- Потерянный обработчик: после истечения аренды безопасный шаг выполняется заново.
set local role service_role;
select public.api_start_execution(
  'a1111111-1111-1111-1111-111111111111', :'wf_id', '{"id": "L-44"}', 'key-00000002'
) ->> 'executionId' as ex2_id \gset
select jsonb_array_length(public.runner_claim_batch(repeat('k', 40), 2));
reset role;
update private.execution_runtime set lease_until = now() - interval '1 second' where execution_id = :'ex2_id';
update pgmq.q_workflow_steps set vt = now() - interval '1 second' where message ->> 'executionId' = :'ex2_id';
set local role service_role;
select is(
  (public.runner_claim_batch(repeat('k', 40), 2) -> 0 ->> 'nodeId'),
  'start',
  'после истечения аренды шаг выдаётся снова'
);
select results_eq(
  format($$ select attempt_no, status::text from public.step_attempts where execution_id = %L order by attempt_no $$, :'ex2_id'),
  $$ values (1, 'interrupted'), (2, 'running') $$,
  'прерванная попытка отмечена, создана новая'
);
reset role;

-- ---------------------------------------------------------------- детали
select pg_temp.login_as('a2222222-2222-2222-2222-222222222222');
select results_eq(
  format($$ select d->>'trigger', d#>>'{attempts,1,note}', d->>'status' from public.get_execution_details(%L) d $$, :'ex_id'),
  $$ values (null::text, null::text, 'succeeded') $$,
  'Viewer видит только метаданные'
);
reset role;
select pg_temp.login_as('a1111111-1111-1111-1111-111111111111');
select results_eq(
  format($$ select jsonb_array_length(d -> 'attempts'), d -> 'attempts' -> 1 -> 'note' ->> 'message', d ->> 'status'
            from public.get_execution_details(%L) d $$, :'ex_id'),
  $$ values (2, 'Заявка L-42', 'succeeded') $$,
  'участник видит шаги, заметки и итог'
);
reset role;

-- ---------------------------------------------------------------- лимит
insert into public.executions (workspace_id, workflow_id, version_id, source, status, created_by)
select 'b1111111-1111-1111-1111-111111111111', :'wf_id', published_version_id, 'manual', 'queued',
       'a1111111-1111-1111-1111-111111111111'
from public.workflows, generate_series(1, 28)
where id = :'wf_id';

set local role service_role;
select throws_ok(
  format($$ select public.api_start_execution('a1111111-1111-1111-1111-111111111111', %L, '{}', 'key-00000003') $$, :'wf_id'),
  '54000', 'RATE_LIMITED',
  'не больше 30 ручных запусков в минуту'
);
reset role;

select * from finish();
rollback;
