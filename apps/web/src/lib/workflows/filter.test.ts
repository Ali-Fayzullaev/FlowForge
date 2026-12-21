import { describe, expect, it } from "vitest";
import type { WorkflowSummary } from "@/lib/data/workflows";
import { filterWorkflows } from "./filter";

function wf(id: string, name: string, patch: Partial<WorkflowSummary> = {}): WorkflowSummary {
  return {
    id,
    name,
    isActive: false,
    triggerType: null,
    versionNumber: null,
    updatedAt: "2026-12-01T10:00:00Z",
    revision: 1,
    archivedAt: null,
    hasDraftChanges: true,
    ...patch,
  };
}

const list = [
  wf("a", "Заявки с сайта", { isActive: true, versionNumber: 2, updatedAt: "2026-12-03T10:00:00Z" }),
  wf("b", "Отчёт за день", { versionNumber: 1, updatedAt: "2026-12-02T10:00:00Z" }),
  wf("c", "Черновик заявки", { updatedAt: "2026-12-04T10:00:00Z" }),
];

describe("filterWorkflows", () => {
  it("ищет без учёта регистра", () => {
    const ids = filterWorkflows(list, { query: "ЗАЯВК", filter: "all", sort: "updated-desc" }).map((w) => w.id);
    expect(ids).toEqual(["c", "a"]);
  });

  it("разделяет включённые, выключенные и черновики", () => {
    const pick = (filter: "active" | "inactive" | "draft") =>
      filterWorkflows(list, { query: "", filter, sort: "updated-desc" }).map((w) => w.id);
    expect(pick("active")).toEqual(["a"]);
    expect(pick("inactive")).toEqual(["b"]);
    expect(pick("draft")).toEqual(["c"]);
  });

  it("сортирует по изменению и по названию", () => {
    expect(filterWorkflows(list, { query: "", filter: "all", sort: "updated-asc" }).map((w) => w.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(filterWorkflows(list, { query: "", filter: "all", sort: "name" }).map((w) => w.id)).toEqual(["a", "b", "c"]);
  });

  it("не меняет исходный массив", () => {
    const copy = [...list];
    filterWorkflows(list, { query: "", filter: "all", sort: "name" });
    expect(list).toEqual(copy);
  });
});
