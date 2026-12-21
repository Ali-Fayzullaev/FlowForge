import { exportGraph } from "@flowforge/engine";
import { getWorkflow } from "@/lib/data/workflows";

/** Скачивание черновика в JSON (ТЗ 4.1). Чужой или недоступный процесс RLS не отдаёт — ответ 404. */
export async function GET(_request: Request, context: RouteContext<"/workflows/[id]/export">) {
  const { id } = await context.params;
  const workflow = await getWorkflow(id);
  if (!workflow?.draftGraph) {
    return Response.json({ error: { code: "NOT_FOUND", message: "Процесс недоступен." } }, { status: 404 });
  }
  const body = `${JSON.stringify(exportGraph(workflow.draftGraph, workflow.name), null, 2)}\n`;
  const ascii = workflow.name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "workflow";
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${ascii}.json"; filename*=UTF-8''${encodeURIComponent(workflow.name)}.json`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
