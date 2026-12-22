// Локальный приёмник изолирован от реальных подключений. В облако не разворачивается.
import { supabaseUrl } from "../_shared/env.ts";
Deno.serve(async (req) => {
  if (!supabaseUrl().startsWith("http://") || req.headers.has("authorization"))
    return new Response(null, { status: 404 });
  const route = new URL(req.url).pathname.split("/").at(-1);
  const attempt = Number(req.headers.get("x-attempt") ?? "1");
  if (route === "lost" && req.method === "POST") console.info("FLOWFORGE_TEST_POST_RECEIVED");
  if (route === "redirect") return Response.redirect("https://example.invalid/");
  if (route === "large") return new Response("x".repeat(262145));
  if (route === "timeout" || route === "lost") await new Promise((r) => setTimeout(r, 11000));
  if (route === "limit" && attempt === 1) return new Response(null, { status: 429, headers: { "Retry-After": "6" } });
  if (route === "reject") return new Response(null, { status: 400 });
  if (route === "retry" && attempt < 3) return new Response(null, { status: 503 });
  return Response.json({ received: true, attempt });
});
