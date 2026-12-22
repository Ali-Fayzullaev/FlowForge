// Export and restore only data created for this check. Run source and target in separate local stacks.
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { readFileSync, unlinkSync } from "node:fs";
import setup from "../tests/e2e/global-setup.ts";
import lead from "../examples/lead-routing.json" with { type: "json" };
const source = process.argv[2] === "source";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, source ? "http://127.0.0.1:55321" : "http://127.0.0.1:56321");
const file = "probe-restore.json";
const path = "backups/" + file;
const cleanup = await setup();
try {
  const admin = createClient(url, process.env.SUPABASE_SECRET_KEY);
  const ws = process.env.E2E_WORKSPACE;
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const { data, error } = await db.auth.signInWithPassword({
    email: process.env.E2E_OWNER_EMAIL,
    password: process.env.E2E_OWNER_PASSWORD,
  });
  if (error) throw error;
  const rpc = async (name, payload) =>
    (await admin.rpc(name, { p_actor_id: data.user.id, ...payload }).throwOnError()).data;
  const run = (action) =>
    execFileSync(process.execPath, ["scripts/workspace.mjs", action, file], {
      encoding: "utf8",
      env: {
        ...process.env,
        FLOWFORGE_LOCAL_PROJECT: source ? "FlowForge" : "FlowForgeCheck",
        FLOWFORGE_FIXTURE_WORKSPACE: ws,
      },
    });
  if (source) {
    const { id } = await rpc("api_create_workflow", { p_workspace_id: ws, p_name: lead.name, p_graph: lead });
    await rpc("api_publish_workflow", { p_workflow_id: id, p_expected_revision: 1 });
    await rpc("api_set_workflow_state", { p_workflow_id: id, p_action: "activate" });
    const result = await rpc("api_start_execution", {
      p_workflow_id: id,
      p_input: lead.nodes[0].config.sample,
      p_idempotency_key: "restore-1",
    });
    for (let i = 0; i < 60; i++) {
      const { data } = await db
        .from("executions")
        .select("status")
        .eq("id", result.executionId)
        .single()
        .throwOnError();
      if (data.status === "succeeded") break;
      await wait(400);
    }
    console.log(run("backup"));
    const archive = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(archive.steps.length, 4);
    assert.equal(archive.runs[0].status, "succeeded");
  } else {
    console.log(run("restore"));
    const flows = (
      await db.from("workflows").select("name,draft_graph,is_active,published_version_id").single().throwOnError()
    ).data;
    assert.equal(flows.is_active, false);
    assert.equal(flows.published_version_id, null);
    assert.deepEqual(flows.draft_graph, lead);
    const { id } = (await db.from("executions").select("id").single().throwOnError()).data;
    const details = (await db.rpc("get_execution_details", { p_execution_id: id }).throwOnError()).data;
    assert.equal(details.attempts.length, 4);
    assert.equal(details.trigger, null);
    assert.equal(details.nodes.length, 5);
    assert.equal(details.status, "succeeded");
    assert.equal(details.versionNumber, 1);
    console.log("A23 OK");
    unlinkSync(path);
  }
} finally {
  await cleanup();
}
