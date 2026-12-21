import type { WorkflowGraph } from "@flowforge/contracts";

/** Первый процесс для пустого кабинета: ручной запуск и запись в журнал. */
export function manualLogExample(): WorkflowGraph {
  return {
    schemaVersion: 1,
    name: "Первый процесс",
    nodes: [
      {
        id: "start",
        type: "manual",
        version: 1,
        name: "Запуск вручную",
        position: { x: 0, y: 0 },
        config: { sample: { id: "L-42", name: "Алия", budget: 120000 } },
      },
      {
        id: "log",
        type: "log",
        version: 1,
        name: "Записать в журнал",
        position: { x: 280, y: 0 },
        config: { message: "Новая заявка {{input.id}} от {{input.name}}" },
      },
    ],
    edges: [{ id: "e-start-log", from: "start", port: "next", to: "log" }],
  };
}
