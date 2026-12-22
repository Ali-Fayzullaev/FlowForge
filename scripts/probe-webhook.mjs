// Force a PostgreSQL cancellation in the isolated QA installation.
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import setup from "../tests/e2e/global-setup.ts";
import lead from "../examples/lead-routing.json" with { type: "json" };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, "http://127.0.0.1:56321");
const args = ["exec", "-i", "supabase_db_FlowForgeCheck", "psql", "-U", "postgres", "-XqtA", "-v", "ON_ERROR_STOP=1"];
const sql = (input) => execFileSync("docker", args, { input, encoding: "utf8" }).trim();
assert.equal(sql("select count(*) from public.workspaces"), "0");
const cleanup = await setup();
try {
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY);
  const workspace = process.env.E2E_WORKSPACE;
  assert.equal(sql("select id from public.workspaces"), workspace);
  const actor = sql("select user_id from public.workspace_members");
  const rpc = async (name, payload) => (await admin.rpc(name, { p_actor_id: actor, ...payload }).throwOnError()).data;
  const graph = { ...lead, nodes: [{ ...lead.nodes[0], type: "webhook", config: {} }, ...lead.nodes.slice(1)] };
  const { id } = await rpc("api_create_workflow", { p_workspace_id: workspace, p_graph: graph, p_name: "Lock test" });
  await rpc("api_publish_workflow", { p_workflow_id: id, p_expected_revision: 1 });
  const hook = await rpc("api_set_workflow_state", { p_workflow_id: id, p_action: "activate" });
  const send = async () => {
    const r = await fetch(url + "/functions/v1/hook/" + hook.publicId, {
      method: "POST",
      headers: {
        "X-FlowForge-Secret": hook.secret,
        "Content-Type": "application/json",
        "Idempotency-Key": "probe-timeout",
      },
      body: JSON.stringify(lead.nodes[0].config.sample),
    });
    assert.equal(r.status, 202);
    return r.json();
  };
  const blocker = spawn("docker", args);
  const end = once(blocker, "exit");
  blocker.stdin.end(
    "begin;select id from public.workflows where id='" + id + "' for update; select pg_sleep(10); rollback;",
  );
  await once(blocker.stdout, "data");
  const start = Date.now();
  const one = await send();
  assert.equal((await end)[0], 0);
  assert(Date.now() - start >= 9000);
  const two = await send();
  assert.equal(two.executionId, one.executionId);
  assert.equal(one.duplicate, false);
  assert.equal(two.duplicate, true);
  for (let i = 0; i < 30 && sql("select status from public.executions") !== "succeeded"; i++) await wait(300);
  assert.equal(sql("select status from public.executions"), "succeeded");
  console.log("Accepted after database timeout, one successful execution");
} finally {
  await cleanup();
}
