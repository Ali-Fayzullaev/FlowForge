import { describe, expect, it } from "vitest";
import { describeExecutionError, executionDetailsSchema, isFinalStatus } from "./execution.ts";

describe("состояния запуска", () => {
  it("различает финальные состояния", () => {
    expect(isFinalStatus("succeeded")).toBe(true);
    expect(isFinalStatus("uncertain")).toBe(true);
    expect(isFinalStatus("running")).toBe(false);
    expect(isFinalStatus("waiting")).toBe(false);
  });

  it("описывает коды ошибок по-русски, неизвестный код показывает как есть", () => {
    expect(describeExecutionError("MISSING_FIELD")).toBe("Нет нужного поля во входных данных");
    expect(describeExecutionError("SOMETHING_NEW")).toBe("SOMETHING_NEW");
    expect(describeExecutionError(null)).toBeNull();
  });
});

describe("executionDetailsSchema", () => {
  it("разбирает ответ get_execution_details", () => {
    const parsed = executionDetailsSchema.parse({
      id: "e1",
      workflowId: "w1",
      workflowName: "Заявки",
      versionNumber: 1,
      status: "failed",
      source: "manual",
      mode: "production",
      currentNodeId: "log",
      errorCode: "MISSING_FIELD",
      rowRevision: 4,
      createdAt: "2026-12-21T16:00:00Z",
      startedAt: "2026-12-21T16:00:00Z",
      finishedAt: "2026-12-21T16:00:01Z",
      nodes: [{ id: "start", type: "manual", name: null }],
      trigger: { id: "L-1" },
      attempts: [
        {
          id: "a1",
          nodeId: "log",
          nodeType: "log",
          attemptNo: 1,
          seq: 2,
          status: "failed",
          port: null,
          errorCode: "MISSING_FIELD",
          errorMessage: "Нет поля input.name.",
          errorPath: "input.name",
          input: { id: "L-1" },
          output: null,
          note: null,
          startedAt: "2026-12-21T16:00:00Z",
          finishedAt: "2026-12-21T16:00:01Z",
        },
      ],
    });
    expect(parsed.attempts[0]?.errorPath).toBe("input.name");
  });
});
