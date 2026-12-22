"use client";

import { PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { isTriggerType, type NodeType } from "@flowforge/contracts";
import { listNodeDescriptors, NODE_CATEGORY_LABELS, type NodeCategory } from "@flowforge/node-catalog";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Input } from "@/components/ui/input";
import { NodeIcon } from "@/components/workflows/node-meta";
import { useEditor } from "@/lib/editor/context";

export const NODE_DRAG_TYPE = "application/x-flowforge-node";

const CATEGORY_ORDER: NodeCategory[] = ["trigger", "action", "logic", "data"];

/** Библиотека блоков: перетаскивание на холст или добавление щелчком. */
export function LibraryPanel({ onAdd }: { onAdd: (type: NodeType) => void }) {
  const [query, setQuery] = useState("");
  const hasTrigger = useEditor((s) => s.nodes.some((n) => isTriggerType(n.data.type)));
  const needle = query.trim().toLowerCase();
  const descriptors = listNodeDescriptors().filter(
    (d) =>
      !needle ||
      d.type.includes(needle) ||
      d.label.toLowerCase().includes(needle) ||
      d.description.toLowerCase().includes(needle),
  );

  return (
    <aside aria-label="Блоки" className="flex w-56 2xl:w-60 shrink-0 flex-col border-r bg-sidebar">
      <div className="border-b p-3">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Найти блок"
            aria-label="Найти блок"
            className="pl-8"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {descriptors.length === 0 ? (
          <p className="px-1 py-6 text-center text-[13px] text-muted-foreground">Блоков с таким названием нет.</p>
        ) : null}
        {CATEGORY_ORDER.map((category) => {
          const items = descriptors.filter((d) => d.category === category);
          if (items.length === 0) return null;
          return (
            <section key={category} className="mb-4" aria-label={NODE_CATEGORY_LABELS[category]}>
              <h3 className="mb-1.5 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {NODE_CATEGORY_LABELS[category]}
              </h3>
              <ul className="grid gap-1">
                {items.map((d) => {
                  const blocked = isTriggerType(d.type) && hasTrigger;
                  return (
                    <li key={d.type}>
                      <button
                        type="button"
                        draggable={!blocked}
                        disabled={blocked}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(NODE_DRAG_TYPE, d.type);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={() => onAdd(d.type)}
                        className="group flex w-full items-start gap-2.5 rounded-lg border border-transparent p-2 text-left transition-colors outline-none hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-transparent disabled:hover:bg-transparent"
                        title={blocked ? "В процессе уже есть блок запуска" : `Добавить «${d.label}»`}
                      >
                        <NodeIcon type={d.type} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{d.label}</span>
                          <span className="line-clamp-2 text-xs leading-snug text-muted-foreground">
                            {blocked
                              ? "Запуск уже выбран"
                              : ((
                                  {
                                    manual: "Событие из формы",
                                    log: "Запись в журнал",
                                    if: "Две ветки по условию",
                                    filter: "Проверка данных",
                                    transform: "Выбор полей",
                                    delay: "Пауза до часа",
                                  } as Record<string, string>
                                )[d.type] ?? d.description)}
                          </span>
                        </span>
                        <PlusIcon
                          className="mt-1 hidden size-4 text-muted-foreground opacity-0 group-hover:block transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="flex items-center justify-between border-t p-3 text-xs text-muted-foreground">
        Оформление
        <ThemeToggle />
      </div>
    </aside>
  );
}
