// Edge Function `runner`: исполнитель шагов из очереди workflow_steps (ТЗ, разделы 7.2 и 8.2).
//
// Вызывается только из БД (pg_net) с внутренним ключом X-FlowForge-Runner-Key.
// Ключ сверяет сама функция runner_claim_batch по значению в Vault, поэтому
// без верного ключа runner не получает ни одного задания.
//
// За одно обращение — не больше 10 шагов, до двух одновременно. Новый шаг не
// начинается, если до лимита в 25 секунд осталось меньше 12 секунд. Остаток
// работы остаётся в очереди до следующего вызова.

import { workflowGraphSchema, type WorkflowGraph } from "@flowforge/contracts";
import { executeNode, findNode, isEngineError, nextNodeId } from "@flowforge/engine";
import { deliver, DeliveryError } from "../_shared/network.ts";
import { asJson } from "../_shared/http.ts";
import { adminClient, type Db } from "../_shared/supabase.ts";

const MAX_STEPS = 10;
const CONCURRENCY = 2;
const BUDGET_MS = 25_000;
const MIN_REMAINING_MS = 12_000;

type Job = {
  live: boolean;
  attemptNo: number;
  mode: "test" | "production";
  messageId: number;
  executionId: string;
  attemptId: string;
  leaseToken: string;
  nodeId: string;
  graph: unknown;
  trigger: Record<string, unknown>;
  outputs: Record<string, unknown>;
};

type StepError = { code: string; message: string; path?: string };

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

async function claim(db: Db, key: string, limit: number): Promise<Job[]> {
  const { data, error } = await db.rpc("runner_claim_batch", { p_runner_key: key, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as unknown as Job[];
}

async function runJob(db: Db, job: Job): Promise<void> {
  let input: unknown = job.trigger;
  let result: Record<string, unknown>;

  try {
    const graph: WorkflowGraph = workflowGraphSchema.parse(job.graph);
    const node = findNode(graph, job.nodeId);
    const incoming = graph.edges.find((e) => e.to === node.id);
    input = incoming ? job.outputs[incoming.from] : job.trigger;
    const steps = Object.fromEntries(Object.entries(job.outputs).map(([id, output]) => [id, { output }]));

    let step = await executeNode({ node, scope: { trigger: job.trigger, input, steps } });
    if ((job.mode === "production" || job.live) && (node.type === "http" || node.type === "telegram"))
      step = await deliver(db, job, node.config, step);
    result = {
      status: "succeeded",
      port: step.port,
      delaySeconds: step.delaySeconds,
      input,
      output: step.output,
      note: step.details ?? null,
      nextNodeId: nextNodeId(graph, node.id, step.port),
    };
  } catch (error) {
    if (error instanceof DeliveryError) {
      result = {
        status: error.uncertain ? "uncertain" : "failed",
        input,
        retryable: error.retryable,
        retryAfter: error.retryAfter,
        error: {
          code: error.code,
          message: error.uncertain
            ? "Проверьте результат у получателя. Запрос не будет повторён."
            : "Ошибка запроса · " + error.code,
        },
      };
    } else {
      const stepError: StepError = isEngineError(error)
        ? error.toJSON()
        : { code: "INTERNAL", message: "Исполнитель не смог выполнить шаг." };
      if (!isEngineError(error)) {
        console.error(JSON.stringify({ executionId: job.executionId, nodeId: job.nodeId, error: "INTERNAL" }));
      }
      result = { status: "failed", input, error: stepError };
    }
  }

  const { data, error } = await db.rpc("runner_finish_step", {
    p_attempt_id: job.attemptId,
    p_lease_token: job.leaseToken,
    p_message_id: job.messageId,
    p_result: asJson(result),
  });
  if (error) {
    // Сообщение вернётся в очередь после окна скрытия, аренда истечёт — шаг повторится.
    console.error(JSON.stringify({ executionId: job.executionId, nodeId: job.nodeId, finishError: error.message }));
  } else if ((data as { accepted?: boolean } | null)?.accepted === false) {
    console.warn(JSON.stringify({ executionId: job.executionId, nodeId: job.nodeId, finish: data }));
  }
}

async function drain(db: Db, key: string, first: Job[], startedAt: number): Promise<number> {
  let processed = 0;
  let batch = first;

  while (batch.length > 0) {
    await Promise.all(batch.map((job) => runJob(db, job)));
    processed += batch.length;

    const remaining = BUDGET_MS - (Date.now() - startedAt);
    const slots = Math.min(CONCURRENCY, MAX_STEPS - processed);
    if (slots <= 0 || remaining < MIN_REMAINING_MS) break;
    batch = await claim(db, key, slots);
  }
  return processed;
}

Deno.serve(async (req) => {
  const startedAt = Date.now();
  if (req.method !== "POST") return new Response(null, { status: 405 });

  const key = req.headers.get("x-flowforge-runner-key");
  if (!key) return new Response(null, { status: 401 });

  const db = adminClient();
  let first: Job[];
  try {
    first = await claim(db, key, CONCURRENCY);
  } catch (error) {
    const unauthorized = (error as { message?: string }).message === "UNAUTHENTICATED";
    if (!unauthorized) console.error(JSON.stringify({ claimError: String((error as Error).message ?? error) }));
    return new Response(null, { status: unauthorized ? 401 : 503 });
  }
  if (first.length === 0) return Response.json({ claimed: 0 });

  // Ответ уходит сразу: вызывающий pg_net не ждёт выполнения шагов.
  const work = drain(db, key, first, startedAt).catch((error) => {
    console.error(JSON.stringify({ drainError: String(error) }));
  });
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  else await work;

  return Response.json({ claimed: first.length }, { status: 202 });
});
