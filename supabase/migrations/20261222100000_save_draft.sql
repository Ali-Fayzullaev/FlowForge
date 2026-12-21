-- FlowForge · Этап 3 · Сохранение черновика с проверкой ревизии.
--
-- Редактор сохраняет черновик через 800 мс после правки и передаёт ревизию,
-- на которой основана правка. Если другая вкладка уже сохранила изменения,
-- команда возвращает REVISION_CONFLICT (HTTP 409) и ничего не перезаписывает
-- (ТЗ, разделы 4.1 и 9.3, проверка A05).

create or replace function public.api_save_draft(
  p_actor_id uuid,
  p_workflow_id uuid,
  p_expected_revision integer,
  p_name text default null,
  p_graph jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wf public.workflows;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  select * into v_wf from public.workflows where id = p_workflow_id for update;
  if v_wf.id is null then
    perform private.raise_app_error('NOT_FOUND', 'Объект недоступен.', 'P0002');
  end if;
  perform private.require_actor_role(p_actor_id, v_wf.workspace_id, array['owner', 'admin', 'editor']::public.workspace_role[]);

  if v_wf.archived_at is not null then
    perform private.raise_app_error('CONFLICT', 'Процесс в архиве. Восстановите его, чтобы изменить.', '55000');
  end if;
  if p_name is not null and (v_name is null or char_length(v_name) > 80) then
    perform private.raise_app_error('VALIDATION_FAILED', 'Название процесса: от 1 до 80 символов.');
  end if;
  if p_graph is not null and jsonb_typeof(p_graph) <> 'object' then
    perform private.raise_app_error('VALIDATION_FAILED', 'Схема должна быть JSON-объектом.');
  end if;
  if p_graph is not null and octet_length(p_graph::text) > 524288 then
    perform private.raise_app_error('PAYLOAD_TOO_LARGE', 'Схема занимает больше 512 КиБ.');
  end if;

  if v_wf.revision <> p_expected_revision then
    perform private.raise_app_error(
      'REVISION_CONFLICT',
      format('Схему уже сохранили в другой вкладке (ревизия %s).', v_wf.revision),
      '40001'
    );
  end if;

  -- Повтор без изменений не создаёт новую ревизию.
  if (v_name is null or v_name = v_wf.name) and (p_graph is null or p_graph = v_wf.draft_graph) then
    return jsonb_build_object('revision', v_wf.revision, 'updatedAt', v_wf.updated_at, 'changed', false);
  end if;

  update public.workflows
  set name = coalesce(v_name, name),
      draft_graph = coalesce(p_graph, draft_graph),
      revision = revision + 1,
      updated_by = p_actor_id
  where id = v_wf.id
  returning * into v_wf;

  return jsonb_build_object('revision', v_wf.revision, 'updatedAt', v_wf.updated_at, 'changed', true);
end;
$$;

revoke all on function public.api_save_draft(uuid, uuid, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.api_save_draft(uuid, uuid, integer, text, jsonb) to service_role;
