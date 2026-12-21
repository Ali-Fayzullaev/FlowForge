-- Проверка владельца установки до создания учётной записи.
-- Скрипт owner:init отказывает заранее и не оставляет лишних пользователей Auth.

create or replace function public.admin_installation_owner()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select owner_user_id from private.installation;
$$;

revoke all on function public.admin_installation_owner() from public, anon, authenticated;
grant execute on function public.admin_installation_owner() to service_role;
