import type { WorkflowSummary } from "@/lib/data/workflows";

export type WorkflowFilter = "all" | "active" | "inactive" | "draft" | "archived";
export type WorkflowSort = "updated-desc" | "updated-asc" | "name";

const collator = new Intl.Collator("ru", { sensitivity: "base", numeric: true });

/** Поиск, фильтр по состоянию и порядок списка процессов. */
export function filterWorkflows(
  workflows: readonly WorkflowSummary[],
  { query, filter, sort }: { query: string; filter: WorkflowFilter; sort: WorkflowSort },
): WorkflowSummary[] {
  const needle = query.trim().toLocaleLowerCase("ru");
  const matches = workflows.filter((w) => {
    if (needle && !w.name.toLocaleLowerCase("ru").includes(needle)) return false;
    switch (filter) {
      case "active":
        return w.isActive;
      case "inactive":
        return !w.isActive && w.versionNumber !== null;
      case "draft":
        return w.versionNumber === null;
      default:
        return true;
    }
  });
  return matches.sort((a, b) => {
    if (sort === "name") return collator.compare(a.name, b.name);
    const diff = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
    return sort === "updated-asc" ? diff : -diff;
  });
}
