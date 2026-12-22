// A13 and A14. Only the empty, isolated FlowForgeCheck installation is eligible.
import { spawnSync, execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import setup from "../tests/e2e/global-setup.ts";
import retry from "../examples/http-retry.json" with { type: "json" };
import lead from "../examples/lead-routing.json" with { type: "json" };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, "http://127.0.0.1:56321");
const edge = "supabase_edge_runtime_FlowForgeCheck";
const sql = (input) =>
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_FlowForgeCheck", "psql", "-U", "postgres", "-XqtA", "-v", "ON_ERROR_STOP=1"],
    { input, encoding: "utf8" },
  ).trim();
assert.equal(sql("select count(*) from public.workspaces"), "0");
const cleanup = await setup();
try {
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY);
  const ws = process.env.E2E_WORKSPACE;
  assert.equal(sql("select id from public.workspaces"), ws);
  const actor = sql("select user_id from public.workspace_members");
  const rpc = async (name, payload) => (await admin.rpc(name, { p_actor_id: actor, ...payload }).throwOnError()).data;
  async function publish(graph) {
    const { id } = await rpc("api_create_workflow", { p_workspace_id: ws, p_name: graph.name, p_graph: graph });
    await rpc("api_publish_workflow", { p_workflow_id: id, p_expected_revision: 1 });
    await rpc("api_set_workflow_state", { p_workflow_id: id, p_action: "activate" });
    return id;
  }
  const safe = await publish(lead);
  retry.nodes[1].config.method = "POST";
  retry.nodes[1].config.path = "/lost";
  const unsafe = await publish(retry);
  const since = new Date().toISOString();
  const count = () => {
    const result = spawnSync("docker", ["logs", "--since", since, edge], { encoding: "utf8" });
    return (result.stdout + result.stderr).split("FLOWFORGE_TEST_POST_RECEIVED").length - 1;
  };
  // Claim a safe job inside its enqueue transaction. Drop the lease without finishing.
  const start = Date.now();
  const first = sql(`begin;
 select public.api_start_execution('${actor}','${safe}','${JSON.stringify(lead.nodes[0].config.sample)}','probe-manual')->>'executionId';
 select jsonb_array_length(public.runner_claim_batch(private.runner_secret('flowforge_runner_key'),1));commit;`).split(
    "\n",
  );
  assert.equal(first[1], "1");
  const request = await rpc("api_start_execution", {
    p_workflow_id: unsafe,
    p_input: {},
    p_idempotency_key: "probe-post",
  });
  for (let i = 0; i < 50 && !count(); i++) await wait(150);
  assert.equal(count(), 1, "The local receiver must have accepted the POST");
  assert.equal(sql("select status from public.step_attempts where node_type='http'"), "running");
  execFileSync("docker", ["restart", "--timeout", "0", edge]);
  while (Date.now() - start < 90000) {
    if (sql("select count(*) from public.executions where finished_at is not null") === "2") break;
    await wait(1250);
  }
  const runs = (await admin.from("executions").select("id,status").throwOnError()).data;
  assert.equal(runs.find((r) => r.id === first[0]).status, "succeeded");
  assert.equal(runs.find((r) => r.id === request.executionId).status, "uncertain");
  assert.equal(count(), 1);
  assert.equal(sql("select count(*) from public.step_attempts where status='interrupted'"), "1");
  console.log("Recovery ms", Date.now() - start, "POST count", count());
} finally {
  await cleanup();
}
