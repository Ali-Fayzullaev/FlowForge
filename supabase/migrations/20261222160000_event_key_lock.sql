-- Одновременные доставки одного события раньше упорядочивала блокировка строки
-- webhook. После перехода на FOR SHARE (20261222150000) это делает блокировка
-- самого ключа: повтор ждёт фиксации первой доставки и получает её запуск,
-- а события с разными ключами друг друга не ждут.
create or replace function private.accept_event(w public.workflows, event_scope text, event_id text, body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ex uuid;
 first_id text;
 existing private.event_keys;
 fp text:=private.json_fingerprint(body);
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(event_scope||chr(10)||event_id,0));
 delete from private.event_keys where scope=event_scope and event_key=event_id and expires_at<=now();
 select * into existing from private.event_keys where scope=event_scope and event_key=event_id;
 if found then
   if fp<>existing.payload_fingerprint then return '{"error":"IDEMPOTENCY_CONFLICT"}'; end if;
   return jsonb_build_object('executionId',existing.execution_id,'duplicate',true);
 end if;
 select private.graph_trigger(graph)->>'id' into first_id from public.workflow_versions where id=w.published_version_id;
 insert into public.executions(workspace_id,workflow_id,version_id,source,current_node_id)
 values(w.workspace_id,w.id,w.published_version_id,w.trigger_type::text::public.execution_source,first_id) returning id into ex;
 insert into private.execution_runtime(execution_id,workspace_id,current_node_id,deadline_at)
 values(ex,w.workspace_id,first_id,now()+interval '2 hours');
 insert into private.execution_payloads(execution_id,trigger) values(ex,body);
 insert into private.event_keys(scope,event_key,payload_fingerprint,execution_id,expires_at)
 values(event_scope,event_id,fp,ex,now()+interval '24 hours');
 perform private.enqueue_step(ex,first_id,1);
 perform private.dispatch_runner();
 return jsonb_build_object('executionId',ex,'duplicate',false);
end;
$$;
revoke all on function private.accept_event(public.workflows,text,text,jsonb) from public,anon,authenticated;
