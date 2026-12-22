-- Этап 1: установка, изоляция пространств и запрет прямых изменений (A01, базовая часть A02).
begin;
create extension if not exists pgtap with schema extensions;
\ir helpers.inc

select plan(33);

-- ---------------------------------------------------------------- структура
select has_schema('private');
select tables_are('public', array['profiles', 'workspaces', 'workspace_members', 'workflows', 'workflow_versions', 'executions', 'step_attempts','credentials']);

select is(
  (select count(*)::int from pg_tables
    where schemaname in ('public', 'private') and not rowsecurity),
  0,
  'RLS включён на всех таблицах public и private'
);

-- ---------------------------------------------------------------- данные
select pg_temp.create_user('11111111-1111-1111-1111-111111111111', 'owner-a@flowforge.test');
select pg_temp.create_user('22222222-2222-2222-2222-222222222222', 'owner-b@flowforge.test');
select pg_temp.create_user('33333333-3333-3333-3333-333333333333', 'stranger@flowforge.test');

-- ---------------------------------------------------------------- владелец установки
-- Тест не зависит от локальных данных: строка установки очищается внутри
-- транзакции и восстанавливается откатом в конце файла.
delete from private.installation;

select pg_temp.login_as('11111111-1111-1111-1111-111111111111');
select throws_ok(
  $$ select public.admin_bootstrap_owner('11111111-1111-1111-1111-111111111111') $$,
  '42501', null,
  'authenticated не может вызвать admin_bootstrap_owner'
);
reset role;

set local role service_role;
select is(
  (public.admin_bootstrap_owner('11111111-1111-1111-1111-111111111111') ->> 'created')::boolean,
  true,
  'Первый вызов создаёт владельца установки'
);

select is(
  (public.admin_bootstrap_owner('11111111-1111-1111-1111-111111111111') ->> 'created')::boolean,
  false,
  'Повторный вызов для того же пользователя идемпотентен'
);

select throws_ok(
  $$ select public.admin_bootstrap_owner('22222222-2222-2222-2222-222222222222') $$,
  '23505', 'INSTALLATION_ALREADY_OWNED',
  'Второго владельца установки создать нельзя'
);
reset role;

select is((select count(*)::int from private.installation), 1, 'Ровно одна строка установки');

set local role service_role;
select is(public.admin_installation_owner(), '11111111-1111-1111-1111-111111111111'::uuid, 'service_role видит владельца установки');
reset role;
select pg_temp.login_as('11111111-1111-1111-1111-111111111111');
select throws_ok($$ select public.admin_installation_owner() $$, '42501', null, 'authenticated не видит владельца установки');
reset role;
select is(
  (select count(*)::int from public.workspace_members where user_id = '11111111-1111-1111-1111-111111111111'),
  1,
  'Повтор инициализации не создаёт второе пространство'
);

-- Второе пространство для проверки изоляции (тестовые данные ТЗ 2.1).
insert into public.workspaces (id, name) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Пространство B');
insert into public.profiles (user_id) values ('22222222-2222-2222-2222-222222222222');
insert into public.workspace_members (workspace_id, user_id, role)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'owner');

-- ---------------------------------------------------------------- анонимная роль
select pg_temp.login_anon();
select throws_ok($$ select * from public.workspaces $$, '42501', null, 'anon не читает workspaces');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anon не читает profiles');
select throws_ok($$ select public.get_session_context() $$, '42501', null, 'anon не вызывает get_session_context');
reset role;

-- ---------------------------------------------------------------- изоляция A и B
select pg_temp.login_as('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.workspaces), 1, 'A видит только своё пространство');
select is(
  (select count(*)::int from public.workspaces where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  0,
  'A не видит пространство B по известному ID'
);
select is((select count(*)::int from public.profiles), 1, 'A видит только свой профиль');
select is(
  (select count(*)::int from public.workspace_members where user_id = '22222222-2222-2222-2222-222222222222'),
  0,
  'A не видит участников пространства B'
);
select is(
  public.get_session_context() #>> '{workspace,role}',
  'owner',
  'Контекст сессии A содержит роль owner'
);

-- ---------------------------------------------------------------- запрет прямых изменений
select throws_ok(
  $$ insert into public.workspaces (name) values ('Взлом') $$,
  '42501', null, 'Нельзя создать пространство напрямую'
);
select throws_ok(
  $$ update public.workspace_members set role = 'viewer' $$,
  '42501', null, 'Нельзя менять роли напрямую'
);
select throws_ok(
  $$ update public.profiles set display_name = 'x' $$,
  '42501', null, 'Нельзя менять профиль в обход команд'
);
select throws_ok(
  $$ select * from private.installation $$,
  '42501', null, 'Закрытая схема недоступна клиенту'
);

-- ---------------------------------------------------------------- команды настройки
select throws_ok(
  $$ select public.complete_setup('Алия', 'Mars/Olympus') $$,
  '22023', 'VALIDATION_FAILED',
  'Неизвестный часовой пояс отклоняется'
);
select throws_ok(
  $$ select public.complete_setup('   ', 'Asia/Almaty') $$,
  '22023', 'VALIDATION_FAILED',
  'Пустое имя отклоняется'
);
select is(
  (public.complete_setup('Алия', 'Asia/Almaty') ->> 'onboarded')::boolean,
  true,
  'Настройка профиля завершается'
);
select is(
  (select timezone from public.workspaces),
  'Asia/Almaty',
  'Пространство владельца получает часовой пояс из настройки'
);
select throws_ok(
  $$ select public.update_settings(p_workspace_id => 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', p_retention_days => 30) $$,
  'P0002', 'NOT_FOUND',
  'Чужое пространство неотличимо от несуществующего'
);
select throws_ok(
  $$ select public.update_settings(
       p_workspace_id => (select id from public.workspaces limit 1),
       p_retention_days => 14) $$,
  '22023', 'VALIDATION_FAILED',
  'Срок хранения ограничен 1, 7 или 30 днями'
);
select is(
  (public.update_settings(
     p_workspace_id => (select id from public.workspaces limit 1),
     p_retention_days => 30) #>> '{workspace,retentionDays}')::int,
  30,
  'Владелец меняет срок хранения'
);
reset role;

-- Editor не меняет настройки пространства
insert into public.workspace_members (workspace_id, user_id, role)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'editor');
select pg_temp.login_as('33333333-3333-3333-3333-333333333333');
select throws_ok(
  $$ select public.update_settings(p_workspace_id => 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', p_retention_days => 1) $$,
  '42501', 'FORBIDDEN',
  'Editor не меняет настройки пространства'
);
reset role;

-- Пользователь без членства не проходит настройку
delete from public.workspace_members where user_id = '33333333-3333-3333-3333-333333333333';
select pg_temp.login_as('33333333-3333-3333-3333-333333333333');
select throws_ok(
  $$ select public.complete_setup('Гость', 'UTC') $$,
  '42501', 'FORBIDDEN',
  'Пользователь без пространства не получает доступ'
);
select is(public.get_session_context() -> 'workspace', 'null'::jsonb, 'У постороннего нет пространства в контексте');
reset role;

select * from finish();
rollback;
