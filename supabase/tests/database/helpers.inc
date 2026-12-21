-- Общие помощники тестов. Подключаются из каждого файла через \ir.
-- Создают пользователей Auth и переключают контекст сессии так же,
-- как это делает PostgREST для запросов с JWT.

create or replace function pg_temp.create_user(p_id uuid, p_email text)
returns uuid
language sql
as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '', now(), now(), now(), '{}', '{}')
  returning id;
$$;

create or replace function pg_temp.login_as(p_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end;
$$;

create or replace function pg_temp.login_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
end;
$$;

-- Возврат к postgres выполняется командой `reset role`.
