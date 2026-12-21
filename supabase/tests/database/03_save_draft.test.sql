-- Этап 3: сохранение черновика и конфликт ревизий (A05).
begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(10);

select pg_temp.create_user('c1111111-1111-1111-1111-111111111111', 'editor@flowforge.test');
select pg_temp.create_user('c2222222-2222-2222-2222-222222222222', 'viewer@flowforge.test');
insert into public.workspaces (id, name) values ('d1111111-1111-1111-1111-111111111111', 'Пространство');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('d1111111-1111-1111-1111-111111111111', 'c1111111-1111-1111-1111-111111111111', 'editor'),
  ('d1111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'viewer');

set local role service_role;
select public.api_create_workflow(
  'c1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 'Черновик',
  '{"schemaVersion": 1, "nodes": [], "edges": []}'
) ->> 'id' as wf_id \gset

select throws_ok(
  format($$ select public.api_save_draft('c2222222-2222-2222-2222-222222222222', %L, 1, 'x') $$, :'wf_id'),
  '42501', 'FORBIDDEN',
  'наблюдатель не сохраняет черновик'
);

select is(
  public.api_save_draft('c1111111-1111-1111-1111-111111111111', :'wf_id', 1, null,
    '{"schemaVersion": 1, "nodes": [{"id": "a"}], "edges": []}') - 'updatedAt',
  '{"revision": 2, "changed": true}'::jsonb,
  'сохранение увеличивает ревизию'
);

-- Две вкладки открыли ревизию 2. Первая сохраняет, вторая получает конфликт.
select is(
  (public.api_save_draft('c1111111-1111-1111-1111-111111111111', :'wf_id', 2, 'Вкладка 1') ->> 'revision')::int,
  3,
  'первая вкладка сохраняет ревизию 2'
);
select throws_ok(
  format($$ select public.api_save_draft('c1111111-1111-1111-1111-111111111111', %L, 2, 'Вкладка 2') $$, :'wf_id'),
  '40001', 'REVISION_CONFLICT',
  'вторая вкладка с той же ревизией получает конфликт'
);
select is(
  (select name from public.workflows where id = :'wf_id'),
  'Вкладка 1',
  'изменения первой вкладки не затёрты'
);

select is(
  public.api_save_draft('c1111111-1111-1111-1111-111111111111', :'wf_id', 3, 'Вкладка 1') - 'updatedAt',
  '{"revision": 3, "changed": false}'::jsonb,
  'сохранение без изменений не создаёт ревизию'
);

select throws_ok(
  format($$ select public.api_save_draft('c1111111-1111-1111-1111-111111111111', %L, 3, repeat('я', 81)) $$, :'wf_id'),
  'P0001', 'VALIDATION_FAILED',
  'слишком длинное название отклоняется'
);
select throws_ok(
  format($$ select public.api_save_draft('c1111111-1111-1111-1111-111111111111', %L, 3, null, '[]') $$, :'wf_id'),
  'P0001', 'VALIDATION_FAILED',
  'схема должна быть объектом'
);

select public.api_set_workflow_state('c1111111-1111-1111-1111-111111111111', :'wf_id', 'archive');
select throws_ok(
  format($$ select public.api_save_draft('c1111111-1111-1111-1111-111111111111', %L, 3, 'x') $$, :'wf_id'),
  '55000', 'CONFLICT',
  'архивный процесс не редактируется'
);
reset role;

select pg_temp.login_as('c1111111-1111-1111-1111-111111111111');
select throws_ok(
  format($$ select public.api_save_draft('c1111111-1111-1111-1111-111111111111', %L, 3, 'x') $$, :'wf_id'),
  '42501', null,
  'authenticated не вызывает api_save_draft напрямую'
);
reset role;

select * from finish();
rollback;
