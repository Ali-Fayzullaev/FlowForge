-- Удаляем только секрет, связанный с удаляемой записью, в том числе при очистке тестового пространства.
create function private.remove_binding_secret() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from vault.secrets where id=old.vault_secret_id;
  return old;
end;
$$;
revoke all on function private.remove_binding_secret() from public,anon,authenticated;
create trigger remove_binding_secret after delete on private.credential_bindings
for each row execute function private.remove_binding_secret();
