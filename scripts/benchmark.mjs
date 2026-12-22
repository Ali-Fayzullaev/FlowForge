// Disposable local installation only. Never use the application or linked database.
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import setup from "../tests/e2e/global-setup.ts";
import lead from "../examples/lead-routing.json" with { type: "json" };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url !== "http://127.0.0.1:56321") throw Error("Expected FlowForgeCheck on port 56321");
const sql = (input) =>
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_FlowForgeCheck",
      "psql",
      "-XAtq",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { input, encoding: "utf8" },
  ).trim();
if (sql("select count(*) from public.workspaces") !== "0") throw Error("Expected an empty QA stack");
const cleanup = await setup();
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const workspaceId = process.env.E2E_WORKSPACE;
const initial = sql(
  "select pg_get_functiondef(oid)||';' from pg_proc where pronamespace='public'::regnamespace and proname in ('api_submit_execution','hook_admit')",
);
const raised = initial
  .replace("v_recent >= 30", "v_recent >= 1000")
  .replace(">240 then", ">1000 then")
  .replace(">60 then", ">1000 then");
const p95 = (a) => Math.round([...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1]);
try {
  if (!raised.includes("v_recent >= 1000") || raised.split(">1000 then").length !== 3)
    throw Error("Check QA limit definitions");
  sql("begin;" + raised + "commit;");
  const { data, error } = await db.auth.signInWithPassword({
    email: process.env.E2E_OWNER_EMAIL,
    password: process.env.E2E_OWNER_PASSWORD,
  });
  if (error) throw error;
  async function api(path, body, method = "POST") {
    const res = await fetch(url + "/functions/v1/api/workflows" + path, {
      method,
      headers: {
        authorization: "Bearer " + data.session.access_token,
        apikey: key,
        "Idempotency-Key": crypto.randomUUID(),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const info = await res.json();
    if (!res.ok) throw Error(path + " " + res.status + " " + info.error?.code);
    return info;
  }
  async function publish(graph) {
    const { id } = await api("", { workspaceId, name: "Benchmark", graph });
    await api("/" + id + "/publish", { expectedRevision: 1 });
    return { id, ...(await api("/" + id + "/state", { action: "activate" })) };
  }
  const hook = await publish({
    ...lead,
    nodes: [{ ...lead.nodes[0], type: "webhook", config: {} }, ...lead.nodes.slice(1)],
  });
  const manual = await publish(lead);
  const large = await api("", { workspaceId, name: "50" });
  const nodes = Array.from({ length: 50 }, (_, i) => ({
    ...lead.nodes[i ? 3 : 0],
    id: "n" + i,
    position: { x: i * 280, y: 0 },
  }));
  const edges = nodes.slice(1).map((n, i) => ({ id: "e" + i, from: "n" + i, to: n.id, port: "next" }));
  let revision = 1;
  async function save() {
    nodes[0].position.y = revision;
    const result = await api(
      "/" + large.id,
      { expectedRevision: revision, graph: { schemaVersion: 1, nodes, edges } },
      "PATCH",
    );
    revision = result.revision;
  }
  const event = lead.nodes[0].config.sample;
  async function send() {
    const start = performance.now();
    const response = await fetch(url + "/functions/v1/hook/" + hook.publicId, {
      method: "POST",
      headers: {
        "Idempotency-Key": crypto.randomUUID(),
        "X-FlowForge-Secret": hook.secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(event),
    });
    const { executionId } = await response.json();
    if (response.status !== 202 || !/^[a-f0-9-]{36}$/.test(executionId)) throw Error("hook " + response.status);
    return { ms: performance.now() - start, executionId };
  }
  let updates = [];
  await new Promise((resolve, reject) =>
    db
      .channel("measure")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "step_attempts", filter: "workspace_id=eq." + workspaceId },
        (e) => {
          if (e.new.finished_at) updates.push(Date.now() - Date.parse(e.commit_timestamp));
        },
      )
      .subscribe((s) => {
        if (s === "SUBSCRIBED") resolve();
        else if (s !== "CLOSED") reject(Error(s));
      }),
  );
  async function run() {
    const start = performance.now();
    const { executionId } = await api("/" + manual.id + "/run", { input: event });
    for (let i = 0; i < 400; i++) {
      const { data } = await db.from("executions").select("status").eq("id", executionId).single().throwOnError();
      if (data.status === "succeeded") return performance.now() - start;
      await wait(50);
    }
    throw Error("execution timeout");
  }
  await send();
  await save();
  await run();
  await wait(1500);
  const hooksOnly = process.argv.includes("--hooks-only");
  // --keep-realtime: the step_attempts subscription stays open while webhooks arrive,
  // as on a dashboard someone is watching. Without it the hook series runs unobserved.
  const keepRealtime = process.argv.includes("--keep-realtime");
  if (hooksOnly && !keepRealtime) await db.removeAllChannels();
  for (let round = 1; round <= 3; round++) {
    const saves = [],
      runs = [];
    if (!hooksOnly) {
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        await save();
        saves.push(performance.now() - start);
      }
      await wait(1000);
      updates = [];
      for (let i = 0; i < 100; i++) runs.push(await run());
      await wait(2000);
    }
    const metrics = hooksOnly
      ? { round, hooksOnly, keepRealtime }
      : {
          round,
          saveP95: p95(saves),
          runP95: p95(runs),
          updates: updates.length,
          deliveryP95: p95(updates),
        };
    console.log(metrics);
    // Warm the webhook route at the measured arrival rate, after the sequential run.
    await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        await wait(200 * i);
        return send();
      }),
    );
    const start = performance.now();
    const events = await Promise.all(
      Array.from({ length: 300 }, async (_, i) => {
        await wait(i * 200);
        return send();
      }),
    );
    const recorded = sql(
      "select count(*) from public.executions where workflow_id='" +
        hook.id +
        "' and id in (" +
        events.map((e) => "'" + e.executionId + "'").join(",") +
        ")",
    );
    console.log(
      JSON.stringify({
        ...metrics,
        hookP95: p95(events.map((e) => e.ms)),
        recorded: Number(recorded),
        windowMs: Math.round(performance.now() - start),
      }),
    );
    if (recorded !== "300") throw Error("event count");
    for (let i = 0; i < 90; i++) {
      if (
        sql("select count(*) from public.executions where workflow_id='" + hook.id + "' and finished_at is null") ===
        "0"
      )
        break;
      await wait(1000);
    }
  }
} finally {
  sql("begin;" + initial + "commit;");
  await db.removeAllChannels();
  await cleanup();
}
