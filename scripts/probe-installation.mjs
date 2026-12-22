// A01/A24. A fresh disposable Docker stack named FlowForgeCheck is required.
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, "http://127.0.0.1:56321");
const project = "FlowForgeCheck";
const sql = (input) =>
  execFileSync(
    "docker",
    ["exec", "-i", "supabase_db_" + project, "psql", "-U", "postgres", "-XqtA", "-v", "ON_ERROR_STOP=1"],
    { input, encoding: "utf8" },
  ).trim();
assert.equal(sql("select count(*) from public.workspaces"), "0");
assert.equal(sql("select count(*) from private.installation"), "0");
const account = { email: "owner-" + randomUUID() + "@flowforge.test", password: randomUUID() };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY);
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = createClient(url, publicKey, { auth: { persistSession: false } });
const {
  data: { user },
  error,
} = await admin.auth.admin.createUser({ ...account, email_confirm: true });
if (error) throw error;
const bootstrap = () => admin.rpc("admin_bootstrap_owner", { p_user_id: user.id }).throwOnError();
const seed = () =>
  execFileSync(process.execPath, ["scripts/workspace.mjs", "seed"], {
    encoding: "utf8",
    env: { ...process.env, FLOWFORGE_LOCAL_PROJECT: project },
  });
const first = (await bootstrap()).data;
assert(first.created);
assert.equal(sql("select id from public.workspaces"), first.workspaceId);
try {
  console.log(seed());
  assert.equal(sql("select count(*) from public.workflows"), "6");
  const names = ["db", "rest", "auth", "realtime", "edge_runtime", "kong"].map(
    (service) => "supabase_" + service + "_" + project,
  );
  execFileSync("docker", ["restart", "--timeout", "8", names[0]]);
  for (let i = 0; i < 50; i++) {
    if (
      execFileSync("docker", ["inspect", "--format", "{{.State.Health.Status}}", names[0]], {
        encoding: "utf8",
      }).trim() === "healthy"
    )
      break;
    await wait(1000);
  }
  execFileSync("docker", ["restart", "--timeout", "6", ...names.slice(1)]);
  for (let i = 0; i < 50; i++) {
    const ok = await fetch(url + "/auth/v1/health", { headers: { apikey: publicKey } })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) break;
    await wait(1000);
  }
  const signed = await db.auth.signInWithPassword(account);
  if (signed.error) throw signed.error;
  const again = (await bootstrap()).data;
  assert.equal(again.created, false);
  assert.equal(first.workspaceId, again.workspaceId);
  console.log(seed());
  assert.equal(sql("select count(*) from public.workflows"), "6");
  assert.equal(sql("select count(*) from public.workflows where is_active"), "0");
  const { data: flows } = await db.from("workflows").select("id,draft_graph").throwOnError();
  const lead = flows.find((w) => w.draft_graph.nodes.some((n) => n.id === "urgent"));
  for (const [budget, branch] of [
    [120000, "urgent"],
    [99999, "standard"],
  ]) {
    const r = await fetch(url + "/functions/v1/api/workflows/" + lead.id + "/test", {
      method: "POST",
      headers: {
        authorization: "Bearer " + signed.data.session.access_token,
        apikey: publicKey,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify({ expectedRevision: 1, input: { id: "L-42", name: "Алия", budget } }),
    });
    assert.equal(r.status, 202);
    const { executionId } = await r.json();
    let info;
    for (let i = 0; i < 50; i++) {
      info = (await db.rpc("get_execution_details", { p_execution_id: executionId }).throwOnError()).data;
      if (info.status === "succeeded") break;
      await wait(500);
    }
    assert.equal(info.status, "succeeded");
    assert.equal(info.attempts.at(-1).nodeId, branch);
  }
  console.log("A01 and seeded lead branches OK");
} finally {
  // Only the disposable installation and user initialized above.
  sql("delete from private.installation where owner_user_id='" + user.id + "'");
  await admin.from("workspaces").delete().eq("id", first.workspaceId).throwOnError();
  const result = await admin.auth.admin.deleteUser(user.id);
  if (result.error) throw result.error;
}
