-- Приём webhook без очереди за одной строкой (ADR-020).
--
-- Раньше hook_accept считал лимиты в той же транзакции, что создаёт запуск.
-- Блокировка строки-счётчика держалась до фиксации, а фиксация ждала сброса WAL.
-- Все запросы к одному адресу выстраивались в цепочку: один медленный fsync
-- задерживал всю очередь (p95 до 3,3 с при открытой подписке Realtime).
--
-- Теперь лимиты считает отдельный короткий вызов hook_admit. Он пишет только
-- в нежурналируемую таблицу, поэтому фиксируется без ожидания диска и держит
-- блокировку счётчика микросекунды. Счёт остаётся точным: строка по-прежнему
-- одна на окно. После сбоя PostgreSQL окна обнуляются — это допустимо для лимита.

alter table private.hook_windows set unlogged;

create function public.hook_admit(p_public_id uuid, p_source_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if private.hit('ip:'||p_source_hash)>240 then return '{"error":"RATE_LIMITED"}'; end if;
 if not exists (
   select 1 from public.workflows wf join private.webhooks wh on wh.workflow_id=wf.id
   where wh.public_id=p_public_id and wf.is_active and wf.trigger_type='webhook'
 ) then
   return '{"error":"NOT_FOUND"}';
 end if;
 if private.hit('hook:'||p_public_id)>60 then return '{"error":"RATE_LIMITED"}'; end if;
 return '{}';
end;
$$;
revoke all on function public.hook_admit(uuid,text) from public,anon,authenticated;
grant execute on function public.hook_admit(uuid,text) to service_role;

-- Лимиты проверены в hook_admit. Строка адреса берётся FOR SHARE: параллельные
-- события не ждут друг друга, а ротация секрета и выключение процесса ждут
-- завершения уже принятых событий.
create or replace function public.hook_accept(p_public_id uuid,p_secret_hash text,p_source_hash text,p_key text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.workflows; h private.webhooks;
begin
 select wf.* into w from public.workflows wf join private.webhooks wh on wh.workflow_id=wf.id
 where wh.public_id=p_public_id and wf.is_active and wf.trigger_type='webhook' for share of wf;
 if w.id is null then return '{"error":"NOT_FOUND"}'; end if;
 select * into h from private.webhooks where workflow_id=w.id and public_id=p_public_id for share;
 if h.secret_hash is distinct from decode(p_secret_hash,'hex') or h.workflow_id is null then return '{"error":"NOT_FOUND"}'; end if;
 if p_key is null or p_key!~'^[A-Za-z0-9_.:-]{8,128}$' or jsonb_typeof(p_body)<>'object' then return '{"error":"VALIDATION_FAILED"}'; end if;
 return private.accept_event(w,'hook:'||p_public_id,p_key,p_body);
end;
$$;
revoke all on function public.hook_accept(uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hook_accept(uuid,text,text,text,jsonb) to service_role;
