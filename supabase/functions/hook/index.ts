import { idempotencyKeySchema, isAppErrorCode, jsonObjectSchema, MAX_PAYLOAD_BYTES } from "@flowforge/contracts";
import { z } from "zod";
import { adminClient } from "../_shared/supabase.ts";
import { asJson, json, errorResponse, HttpError, readJson, fromDbError } from "../_shared/http.ts";
async function hash(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req) => {
  const id = crypto.randomUUID();
  try {
    const path = new URL(req.url).pathname.match(/\/hook\/([^/]+)$/);
    if (req.method !== "POST" || !z.uuid().safeParse(path?.[1]).success) throw new HttpError("NOT_FOUND");
    if (
      !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "") ||
      !idempotencyKeySchema.safeParse(req.headers.get("idempotency-key")).success
    )
      throw new HttpError("VALIDATION_FAILED");
    const body = jsonObjectSchema.safeParse(await readJson(req, MAX_PAYLOAD_BYTES));
    if (!body.success) throw new HttpError("VALIDATION_FAILED");
    const source = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
    const db = adminClient();
    const params = {
      p_public_id: path![1]!,
      p_body: asJson(body.data),
      p_secret_hash: await hash(req.headers.get("x-flowforge-secret") ?? ""),
      p_source_hash: await hash(source),
      p_key: req.headers.get("idempotency-key")!.trim(),
    };
    // Limits first, in their own short transaction that touches only an unlogged
    // table: it commits without waiting for the disk, so concurrent deliveries
    // never queue behind one counter row (ADR-020).
    const admission = await db.rpc("hook_admit", {
      p_public_id: params.p_public_id,
      p_source_hash: params.p_source_hash,
    });
    if (admission.error) throw fromDbError(admission.error);
    const admitted: unknown = admission.data;
    if (admitted && typeof admitted === "object" && "error" in admitted && isAppErrorCode(admitted.error))
      throw new HttpError(admitted.error);
    // Retry only transactions PostgreSQL explicitly aborted. Keep the same
    // event key, body and hashes. Never retry a rejection or ambiguous I/O.
    const aborted = new Set(["57014", "40001", "40P01", "55P03"]);
    let response = await db.rpc("hook_accept", params);
    if (response.error && aborted.has(response.error.code)) {
      await new Promise((resolve) => setTimeout(resolve, 100 + Math.floor(Math.random() * 200)));
      response = await db.rpc("hook_accept", params);
    }
    const { data, error } = response;
    if (error && aborted.has(error.code)) throw new HttpError("SERVICE_UNAVAILABLE");
    if (error) throw fromDbError(error);
    if (data && typeof data === "object" && "error" in data && isAppErrorCode(data.error))
      throw new HttpError(data.error);
    return json(data, 202);
  } catch (e) {
    return errorResponse(e instanceof HttpError ? e : new HttpError("INTERNAL"), id);
  }
});
