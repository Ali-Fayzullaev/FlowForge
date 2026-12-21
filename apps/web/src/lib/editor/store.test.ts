import { NodeChangeset } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { manualLogExample } from "@flowforge/engine";
import type { FlowNode } from "./convert";
import { createEditorStore, HISTORY_LIMIT } from "./store";

function setup() {
  return createEditorStore({ workflowId: "wf", name: "Тест", graph: manualLogExample(), revision: 3 });
}

const ids = (store: ReturnType<typeof setup>) => store.getState().nodes.map((n) => n.id);

describe("редактор: добавление и история", () => {
  it("добавляет блок со свободным ID и настройками по умолчанию", () => {
    const store = setup();
    const id = store.getState().addNode("log", { x: 100.7, y: 50 });
    expect(id).toBe("log_2");
    const node = store.getState().nodes.find((n) => n.id === id);
    expect(node?.data.config).toHaveProperty("message");
    expect(node?.position).toEqual({ x: 101, y: 50 });
    expect(node?.selected).toBe(true);
    expect(store.getState().saveState).toBe("dirty");
    expect(store.getState().version).toBe(1);
  });

  it("отменяет и повторяет правку", () => {
    const store = setup();
    store.getState().addNode("log", { x: 0, y: 0 });
    store.getState().undo();
    expect(ids(store)).toEqual(["start", "log"]);
    store.getState().redo();
    expect(ids(store)).toEqual(["start", "log", "log_2"]);
  });

  it("хранит не больше 50 шагов", () => {
    const store = setup();
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) store.getState().addNode("log", { x: i, y: 0 });
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
  });

  it("объединяет подряд идущие правки одного поля", () => {
    const store = setup();
    store.getState().updateNode("log", { config: { message: "a" } }, "message");
    store.getState().updateNode("log", { config: { message: "ab" } }, "message");
    store.getState().updateNode("log", { name: "Шаг" }, "name");
    expect(store.getState().past).toHaveLength(2);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().nodes[1]?.data.config).toEqual(manualLogExample().nodes[1]?.config);
  });

  it("перетаскивание — один шаг истории, сохранение после отпускания", () => {
    const store = setup();
    const move = (x: number, dragging: boolean) =>
      store
        .getState()
        .applyNodeChanges(
          new NodeChangeset<FlowNode>([{ id: "log", type: "position", position: { x, y: 0 }, dragging }]),
        );
    move(10, true);
    move(20, true);
    expect(store.getState().version).toBe(0);
    move(30, false);
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().version).toBe(1);
    store.getState().undo();
    expect(store.getState().nodes[1]?.position).toEqual(manualLogExample().nodes[1]?.position);
  });

  it("выделение и размеры не считаются правкой", () => {
    const store = setup();
    store.getState().applyNodeChanges(
      new NodeChangeset<FlowNode>([
        { id: "log", type: "select", selected: true },
        { id: "log", type: "dimensions", dimensions: { width: 200, height: 60 } },
      ]),
    );
    expect(store.getState().version).toBe(0);
    expect(store.getState().past).toHaveLength(0);
    expect(store.getState().nodes[1]?.selected).toBe(true);
  });
});

describe("редактор: связи", () => {
  it("запрещает петлю, вход в запуск, занятый вход и цикл", () => {
    const store = setup();
    const s = store.getState();
    expect(s.canConnect({ source: "log", target: "log", sourceHandle: "next", targetHandle: null })).toBe(false);
    expect(s.canConnect({ source: "log", target: "start", sourceHandle: "next", targetHandle: null })).toBe(false);
    s.addNode("log", { x: 0, y: 0 });
    expect(
      store.getState().canConnect({ source: "log_2", target: "log", sourceHandle: "next", targetHandle: null }),
    ).toBe(false);
    store.getState().connect({ source: "log", target: "log_2", sourceHandle: "next", targetHandle: null });
    store.getState().addNode("log", { x: 0, y: 0 });
    store.getState().connect({ source: "log_2", target: "log_3", sourceHandle: "next", targetHandle: null });
    // log_3 → log ведёт к циклу и к занятому входу; log_3 → log_2 — цикл.
    expect(
      store.getState().canConnect({ source: "log_3", target: "log_2", sourceHandle: "next", targetHandle: null }),
    ).toBe(false);
  });

  it("новая связь из того же выхода заменяет старую", () => {
    const store = setup();
    store.getState().addNode("log", { x: 0, y: 0 });
    store.getState().connect({ source: "start", target: "log_2", sourceHandle: "next", targetHandle: null });
    const edges = store.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ source: "start", target: "log_2", sourceHandle: "next" });
  });
});

describe("редактор: выделенные блоки", () => {
  it("дублирует выделенное с новыми ID и без блока запуска", () => {
    const store = setup();
    store.getState().applyNodeChanges(
      new NodeChangeset<FlowNode>([
        { id: "start", type: "select", selected: true },
        { id: "log", type: "select", selected: true },
      ]),
    );
    store.getState().duplicateSelection();
    expect(ids(store)).toEqual(["start", "log", "log_2"]);
    expect(
      store
        .getState()
        .nodes.filter((n) => n.selected)
        .map((n) => n.id),
    ).toEqual(["log_2"]);
  });

  it("удаляет выделенный блок вместе с его связями", () => {
    const store = setup();
    store.getState().selectOnly("log");
    store.getState().deleteSelection();
    expect(ids(store)).toEqual(["start"]);
    expect(store.getState().edges).toHaveLength(0);
  });
});

describe("редактор: состояние сохранения", () => {
  it("помечает сохранённым только ту версию, что ушла на сервер", () => {
    const store = setup();
    store.getState().rename("Новое");
    store.getState().markSaving(1);
    store.getState().rename("Новее");
    store.getState().markSaved(1, 4);
    expect(store.getState()).toMatchObject({ saveState: "dirty", revision: 4, savedVersion: 1 });
  });

  it("конфликт не сбрасывается новой правкой", () => {
    const store = setup();
    store.getState().markSaveFailed("Конфликт", true);
    store.getState().rename("Ещё");
    expect(store.getState().saveState).toBe("conflict");
  });
});
