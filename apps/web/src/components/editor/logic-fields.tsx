"use client";
import { useContext, useState } from "react";
import { BracesIcon, PlusIcon, XIcon } from "lucide-react";
import { operators } from "@flowforge/node-catalog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useEditor } from "@/lib/editor/context";
import type { FlowNode } from "@/lib/editor/convert";
import { TestContext } from "./test-panel";

const choice =
  "h-9 w-full rounded-lg border bg-background px-2 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-primary/40";
const hidden = /password|token|secret|authorization|cookie|api[_-]?key|credential|private[_-]?key/i;
function paths(value: unknown, path: string, out: string[], depth = 0) {
  if (!value || typeof value !== "object" || depth >= 6) return;
  for (const [k, v] of Object.entries(value)) {
    if (out.length >= 100) return;
    if (
      hidden.test(k) ||
      ["constructor", "__proto__", "prototype"].includes(k) ||
      (!Array.isArray(value) && !/^[a-zA-Z_][\w-]*$/.test(k))
    )
      continue;
    const next = Array.isArray(value) ? path + "[" + k + "]" : path + "." + k;
    out.push(next);
    paths(v, next, out, depth + 1);
  }
}
export function Variables({ id, insert }: { id: string; insert: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { result } = useContext(TestContext);
  const nodes = useEditor((s) => s.nodes);
  const edges = useEditor((s) => s.edges);
  const options: string[] = [];
  const seen = new Set([id]);
  let cursor = id;
  const parents: FlowNode[] = [];
  while (true) {
    const from = edges.find((e) => e.target === cursor)?.source;
    const node = nodes.find((n) => n.id === from);
    if (!node || seen.has(node.id)) break;
    seen.add(node.id);
    parents.unshift(node);
    cursor = node.id;
  }
  const trigger = parents[0]?.data.config.sample ?? result?.trigger;
  let input: unknown = trigger;
  for (const n of parents) {
    const saved = result?.attempts.findLast((a) => a.nodeId === n.id && a.status === "succeeded")?.output;
    input = saved ?? (n.data.type === "transform" ? n.data.config.fields : input);
    paths(input, "steps." + n.id + ".output", options);
  }
  const direct: string[] = [];
  paths(input, "input", direct);
  paths(trigger, "trigger", direct);
  const filtered = [...direct, ...options].filter((s) => s.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="xs" variant="ghost" className="text-primary">
          <BracesIcon />
          Переменная
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <Input
          aria-label="Поиск переменной"
          placeholder="Поиск поля…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="grid max-h-56 overflow-auto">
          {filtered.length ? (
            filtered.map((path) => (
              <button
                key={path}
                type="button"
                className="rounded-md p-2 text-left font-mono text-xs break-all hover:bg-muted focus:bg-muted"
                onClick={() => {
                  insert("{{" + path + "}}");
                  setOpen(false);
                  setSearch("");
                }}
              >
                {path}
              </button>
            ))
          ) : (
            <p className="p-2 text-xs text-muted-foreground">
              Введите путь вручную или запустите тест с примером данных.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Value({
  id,
  label,
  value,
  change,
}: {
  id: string;
  label: string;
  value: unknown;
  change: (v: unknown) => void;
}) {
  const kind =
    value === null ? "null" : typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
  return (
    <div className="grid min-w-0 gap-1.5">
      <div className="flex items-center justify-between text-xs font-medium">
        {label}
        <Variables id={id} insert={change} />
      </div>
      <div className="grid min-w-0 gap-1">
        <select
          aria-label={"Тип · " + label}
          value={kind}
          className={choice + " !h-7 !w-fit !text-xs !border-none !shadow-none !bg-muted"}
          onChange={(e) =>
            change(({ number: 0, string: "", boolean: true, null: null } as Record<string, unknown>)[e.target.value])
          }
        >
          <option value="string">Текст / ƒ</option>
          <option value="number">Число</option>
          <option value="boolean">Да / Нет</option>
          <option value="null">null</option>
        </select>
        {kind === "string" ? (
          <Textarea
            className="min-h-12 resize-y font-mono !text-xs break-all"
            aria-label={label}
            rows={2}
            value={String(value ?? "")}
            onChange={(e) => change(e.target.value)}
          />
        ) : kind === "boolean" ? (
          <select
            className={choice}
            aria-label={label}
            value={String(value)}
            onChange={(e) => change(e.target.value === "true")}
          >
            <option value="true">Да</option>
            <option value="false">Нет</option>
          </select>
        ) : (
          <Input
            aria-label={label}
            disabled={kind === "null"}
            className="min-w-0 font-mono !text-xs"
            type={kind === "number" ? "number" : "text"}
            value={String(value === undefined ? "" : value)}
            onChange={(e) => change(kind === "number" ? Number(e.target.value) : e.target.value)}
          />
        )}
      </div>
    </div>
  );
}

export function LogicFields({ node }: { node: FlowNode }) {
  const update = useEditor((s) => s.updateNode);
  const { type, config: c } = node.data;
  const patch = (changes: Record<string, unknown>, key: string) =>
    update(node.id, { config: { ...c, ...changes } }, key);
  const set = (key: string) => (v: unknown) => patch({ [key]: v }, key);
  const [duplicate, setDuplicate] = useState(false);
  if (type === "delay")
    return (
      <div className="grid gap-3">
        <label className="grid gap-2 text-sm font-medium">
          Задержка в секундах
          <Input
            type="number"
            min={1}
            max={3600}
            value={String(c.seconds ?? "")}
            onChange={(e) => set("seconds")(e.target.value ? Number(e.target.value) : null)}
          />
        </label>
        <div className="flex gap-2">
          {[5, 30, 60, 300].map((s) => (
            <Button
              key={s}
              size="xs"
              variant={c.seconds === s ? "default" : "outline"}
              onClick={() => set("seconds")(s)}
            >
              {s < 60 ? s + " с" : s / 60 + " мин"}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Вкладку можно закрыть. Сервер продолжит процесс по таймеру.</p>
      </div>
    );
  if (type === "transform") {
    const fields = Object.entries(c.fields && typeof c.fields === "object" ? c.fields : {});
    const save = (next: [string, unknown][]) => {
      const unique = Object.fromEntries(next);
      setDuplicate(Object.keys(unique).length !== next.length);
      if (Object.keys(unique).length === next.length) set("fields")(unique);
    };
    return (
      <div className="grid min-w-0 gap-2">
        {fields.map(([k, v], i) => (
          <div key={i} className="grid min-w-0 gap-2 rounded-xl border bg-card p-3 shadow-xs">
            <div className="flex items-center gap-1">
              <Input
                aria-label={"Поле " + (i + 1)}
                placeholder="Название поля"
                value={k}
                onChange={(e) => save(fields.map((pair, j) => (j === i ? [e.target.value, v] : pair)))}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={"Убрать поле " + (i + 1)}
                onClick={() => save(fields.filter((_, j) => j !== i))}
              >
                <XIcon />
              </Button>
            </div>
            <Value
              id={node.id}
              label={"Значение " + (i + 1)}
              value={v}
              change={(value) => save(fields.map((pair, j) => (j === i ? [k, value] : pair)))}
            />
          </div>
        ))}
        {duplicate && (
          <p role="alert" className="text-xs text-danger">
            Поле с таким именем уже есть.
          </p>
        )}
        <Button variant="outline" size="sm" onClick={() => save([...fields, ["", ""]])}>
          <PlusIcon />
          Добавить поле
        </Button>
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-3 rounded-xl border bg-card p-3 shadow-xs">
      <Value id={node.id} label="Что сравнить" value={c.left} change={set("left")} />
      <label className="grid gap-1.5 text-xs font-medium">
        Оператор
        <select
          className={choice}
          value={String(c.operator ?? "")}
          onChange={(e) =>
            patch(
              {
                operator: e.target.value,
                right: e.target.value === "exists" ? undefined : c.right === undefined ? "" : c.right,
              },
              "operator",
            )
          }
        >
          {Object.entries(operators).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
      </label>
      {c.operator !== "exists" && <Value id={node.id} label="С чем сравнить" value={c.right} change={set("right")} />}
      <div className="flex flex-wrap gap-2 border-t pt-3 text-xs">
        <span className="font-medium text-emerald-600 dark:text-emerald-400">✓ Да · продолжить</span>
        <span className="text-orange-700 dark:text-orange-300">
          × Нет · {type === "if" ? "другая ветка" : "завершить"}
        </span>
      </div>
    </div>
  );
}
