// Local offline administrative operations. Never read .env or contact a linked project.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { localProjectId, ROOT } from "./lib/env.mjs";

const [action, file = "workspace.json"] = process.argv.slice(2);
const project = process.env.FLOWFORGE_LOCAL_PROJECT ?? localProjectId();
if (!/^FlowForge[A-Za-z0-9]*$/.test(project) || !/^[-_A-Za-z0-9]+\.json$/.test(file))
  throw Error("Invalid project or file name");
function sql(input) {
  const proc = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_" + project,
      "psql",
      "-XqtA",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  if (proc.status !== 0)
    throw Error(
      "Операция прервана. Проверьте локальную БД, миграции, формат копии и пустое пространство для восстановления.",
    );
  return proc.stdout.trim();
}
const owner = sql("select public.admin_installation_owner()");
const ws =
  process.env.FLOWFORGE_FIXTURE_WORKSPACE ??
  sql(
    "select workspace_id from public.workspace_members where role='owner' and user_id=public.admin_installation_owner() order by created_at limit 1",
  );
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
if (!uuid.test(ws)) throw Error("Создайте владельца через pnpm owner:init.");
const path = resolve(ROOT, "backups", file);
const dataSql = (value) =>
  "convert_from(decode('" + Buffer.from(JSON.stringify(value)).toString("base64") + "','base64'),'UTF8')::jsonb";
if (action === "seed") {
  if (!uuid.test(owner) || process.env.FLOWFORGE_FIXTURE_WORKSPACE) throw Error("Требуется владелец установки");
  const examples = ["lead-routing", "order-vip", "order-delay", "order-filter", "http-retry", "schedule"].map((file) =>
    JSON.parse(readFileSync(resolve(ROOT, "examples", file + ".json"), "utf8")),
  );
  const result = sql(`begin;
 select pg_advisory_xact_lock(hashtext('demo:'||'${ws}'));
 with added as (select public.api_create_workflow('${owner}','${ws}',e->>'name',e-'name')
 from jsonb_array_elements(${dataSql(examples)}) e
 where not exists(select 1 from public.workflows w where workspace_id='${ws}' and (name=e->>'name' or draft_graph=e-'name')))
 select count(*) from added;
 commit;`);
  console.log("Добавлено выключенных черновиков", result);
} else if (action === "backup") {
  // One consistent snapshot. Never dump Vault, sessions, webhook keys, queue or payloads.
  const raw = sql(`with runs as (select * from public.executions where workspace_id='${ws}' and finished_at is not null)
 select jsonb_build_object('format',1,
 'flows',array(select to_jsonb(w)-'workspace_id'-'created_by'-'updated_by' from public.workflows w where workspace_id='${ws}'),
 'versions',array(select to_jsonb(v)-'workspace_id'-'created_by' from public.workflow_versions v where workspace_id='${ws}'),
 'runs',array(select to_jsonb(e)-'workspace_id'-'created_by' from runs e),
 'steps',array(select to_jsonb(s)-'workspace_id' from public.step_attempts s join runs e on e.id=s.execution_id),
 'snapshots',array(select jsonb_build_object('id',e.id,'graph',r.test_snapshot,'live',r.live_test) from runs e join private.execution_runtime r on r.execution_id=e.id where e.mode='test')); `);
  const data = JSON.parse(raw);
  for (const item of [...data.flows, ...data.versions, ...data.snapshots]) {
    for (const node of (item.draft_graph ?? item.graph)?.nodes ?? []) if (node.config) delete node.config.credentialId;
  }
  mkdirSync(resolve(ROOT, "backups"), { recursive: true });
  writeFileSync(path, JSON.stringify(data), { flag: "wx", mode: 0o600 });
  console.log("Сохранены процессы и завершённые запуски", data.flows.length, data.runs.length);
} else if (action === "restore") {
  const archive = JSON.parse(readFileSync(path, "utf8"));
  if (
    archive.format !== 1 ||
    !archive.flows?.length ||
    !Array.isArray(archive.steps) ||
    !Array.isArray(archive.versions) ||
    !Array.isArray(archive.runs) ||
    archive.runs.some((r) => !r.finished_at)
  )
    throw Error("Нужна копия формата 1 с завершёнными запусками.");
  // No live credentials or runtime queues can be restored. Republish from a reviewed draft.
  sql(`begin;
 lock public.workflows,public.executions,public.workflow_versions,public.credentials in access exclusive mode;
 do $$ begin
 if exists(select 1 from public.workflows) or exists(select 1 from public.credentials)
 or not exists(select 1 from public.workspace_members where workspace_id='${ws}' and role='owner')
 then raise exception 'Expected an empty target installation'; end if;
 end $$;
 create temp table snapshot on commit drop as select ${dataSql(archive)} as b;
 insert into public.workflows(id,workspace_id,name,draft_graph,revision,archived_at,created_at,updated_at)
 select w.id,'${ws}',w.name,w.draft_graph,w.revision+1,w.archived_at,w.created_at,w.updated_at
 from snapshot,jsonb_populate_recordset(null::public.workflows,b->'flows') w;
 -- Historical versions have no credential IDs. Only bypass the two connection checks
 -- inside this locked transaction. All FK, status and workspace checks remain enabled.
 alter table public.workflow_versions disable trigger version_connections;
 alter table public.executions disable trigger execution_connections;
 insert into public.workflow_versions(id,workspace_id,workflow_id,number,draft_revision,graph,trigger_type,created_at)
 select v.id,'${ws}',v.workflow_id,v.number,v.draft_revision,v.graph,v.trigger_type,v.created_at
 from snapshot,jsonb_populate_recordset(null::public.workflow_versions,b->'versions') v;
 insert into public.executions(id,workspace_id,workflow_id,version_id,mode,source,status,row_revision,current_node_id,error_code,retry_of,created_at,started_at,finished_at,outcome)
 select e.id,'${ws}',e.workflow_id,e.version_id,e.mode,e.source,e.status,e.row_revision,e.current_node_id,e.error_code,e.retry_of,e.created_at,e.started_at,e.finished_at,e.outcome
 from snapshot,jsonb_populate_recordset(null::public.executions,b->'runs') e;
 alter table public.workflow_versions enable trigger version_connections;
 alter table public.executions enable trigger execution_connections;
 insert into public.step_attempts(id,workspace_id,execution_id,node_id,node_type,attempt_no,seq,status,row_revision,port,error_code,started_at,finished_at,unsafe)
 select s.id,'${ws}',s.execution_id,s.node_id,s.node_type,s.attempt_no,s.seq,s.status,s.row_revision,s.port,s.error_code,s.started_at,s.finished_at,s.unsafe
 from snapshot,jsonb_populate_recordset(null::public.step_attempts,b->'steps') s;
 insert into private.execution_runtime(execution_id,workspace_id,deadline_at,test_snapshot,live_test)
 select e.id,'${ws}',e.finished_at,s.graph,coalesce(s.live,false) from snapshot,jsonb_to_recordset(b->'snapshots') as s(id uuid,graph jsonb,live boolean)
 join public.executions e on e.id=s.id and e.workspace_id='${ws}' and e.mode='test';
 commit;`);
  console.log("Восстановлены отключённые черновики и история", archive.flows.length, archive.runs.length);
} else throw Error("Use seed, backup or restore");
