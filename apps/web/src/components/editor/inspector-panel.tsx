"use client";

import { CopyIcon, MousePointerClickIcon, Trash2Icon } from "lucide-react";
import { LogicFields, Variables } from "./logic-fields";
import { NetworkFields } from "./network-fields";
import { Schedule } from "./events";
import { TestButton } from "./test-panel";
import { useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { getNodeDescriptor, type ConfigField } from "@flowforge/node-catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NodeIcon } from "@/components/workflows/node-meta";
import { useEditor } from "@/lib/editor/context";
import type { FlowNode } from "@/lib/editor/convert";

/** Панель параметров: настройки выбранного блока по описанию из каталога. */
export function InspectorPanel() {
  const selected = useEditor(useShallow((s) => s.nodes.filter((n) => n.selected).map((n) => n.id)));

  return (
    <aside aria-label="Параметры" className="flex w-80 shrink-0 flex-col overflow-y-auto border-l bg-sidebar">
      {selected.length === 1 && selected[0] ? (
        <NodeInspector key={selected[0]} nodeId={selected[0]} />
      ) : selected.length > 1 ? (
        <MultiSelection count={selected.length} />
      ) : (
        <NothingSelected />
      )}
    </aside>
  );
}

function NothingSelected() {
  const count = useEditor((s) => s.nodes.length);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <MousePointerClickIcon className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{count === 0 ? "Схема пуста" : "Блок не выбран"}</p>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {count === 0
          ? "Начните с блока запуска: перетащите его из библиотеки слева или щёлкните по нему."
          : "Выберите блок на холсте, чтобы настроить его. Связь создаётся протягиванием от выхода блока к входу следующего."}
      </p>
    </div>
  );
}

function MultiSelection({ count }: { count: number }) {
  const duplicate = useEditor((s) => s.duplicateSelection);
  const remove = useEditor((s) => s.deleteSelection);
  return (
    <div className="grid gap-4 p-4">
      <p className="text-sm font-medium">Выбрано блоков: {count}</p>
      <SelectionActions onDuplicate={duplicate} onDelete={remove} />
    </div>
  );
}

function SelectionActions({ onDuplicate, onDelete }: { onDuplicate: () => void; onDelete: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="button" variant="outline" size="sm" onClick={onDuplicate} title="Ctrl+D">
        <CopyIcon aria-hidden="true" />
        Дублировать
      </Button>
      <Button type="button" variant="destructive" size="sm" onClick={onDelete} title="Delete">
        <Trash2Icon aria-hidden="true" />
        Удалить
      </Button>
    </div>
  );
}

function NodeInspector({ nodeId }: { nodeId: string }) {
  const node = useEditor((s) => s.nodes.find((n) => n.id === nodeId));
  const issues = useEditor(useShallow((s) => s.issues.filter((i) => i.nodeId === nodeId)));
  const updateNode = useEditor((s) => s.updateNode);
  const duplicate = useEditor((s) => s.duplicateSelection);
  const remove = useEditor((s) => s.deleteSelection);
  const nameId = useId();
  if (!node) return null;

  const descriptor = getNodeDescriptor(node.data.type, node.data.version);
  const parsed = descriptor?.configSchema.safeParse(node.data.config);
  const fieldError = (key: string) =>
    parsed && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === key)?.message : undefined;

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <div className="flex items-start gap-3">
        <NodeIcon type={node.data.type} />
        <div className="min-w-0">
          <p className="text-sm font-medium">{descriptor?.label ?? node.data.type}</p>
          <p className="text-xs leading-snug text-muted-foreground">{descriptor?.description}</p>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={nameId}>Название шага</Label>
        <Input
          id={nameId}
          value={node.data.name ?? ""}
          maxLength={80}
          placeholder={descriptor?.label}
          onChange={(event) => updateNode(nodeId, { name: event.target.value }, "name")}
        />
        <p className="text-xs text-muted-foreground">
          ID для выражений: <code className="font-mono text-foreground/80">{`{{steps.${nodeId}.output}}`}</code>
        </p>
      </div>

      {["if", "filter", "transform", "delay"].includes(node.data.type) ? (
        <LogicFields node={node} />
      ) : (
        descriptor?.fields.map((field) => (
          <ConfigFieldInput
            key={field.key}
            field={field}
            node={node}
            error={fieldError(field.key)}
            onChange={(value) => updateNode(nodeId, { config: { ...node.data.config, [field.key]: value } }, field.key)}
          />
        ))
      )}

      {(node.data.type === "http" || node.data.type === "telegram") && <NetworkFields node={node} />}
      {node.data.type === "http" &&
        ["params", ...(node.data.config.method === "POST" ? ["body"] : [])].map((key) => (
          <JsonFieldInput
            key={key}
            id={key}
            field={{
              kind: "json",
              key,
              label: key === "params" ? "Параметры запроса" : "Тело JSON",
              hint: "Можно использовать выражения в значениях.",
            }}
            value={node.data.config[key]}
            onChange={(value) => updateNode(nodeId, { config: { ...node.data.config, [key]: value } }, key)}
          />
        ))}
      {node.data.type === "schedule" && <Schedule node={node} />}
      {node.data.type === "webhook" && (
        <p className="rounded-lg border bg-card p-3 text-sm">
          При первом включении вы получите адрес POST и одноразовый секрет. Тест использует введённый JSON.
        </p>
      )}
      <TestButton nodeId={nodeId} />
      {issues.length > 0 ? (
        <ul
          className="grid gap-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
          aria-label="Замечания"
        >
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${index}`} className="text-[13px] text-destructive">
              {issue.message}
            </li>
          ))}
        </ul>
      ) : null}

      <SelectionActions onDuplicate={duplicate} onDelete={remove} />
    </div>
  );
}

function ConfigFieldInput({
  field,
  node,
  error,
  onChange,
}: {
  field: ConfigField;
  node: FlowNode;
  error: string | undefined;
  onChange: (value: unknown) => void;
}) {
  const id = useId();
  const describedBy = `${id}-hint`;
  const value = node.data.config[field.key];

  if (field.kind === "json") {
    return <JsonFieldInput id={id} field={field} value={value} onChange={onChange} />;
  }

  const text = typeof value === "string" ? value : "";
  const shared = {
    id,
    value: text,
    maxLength: field.maxLength,
    placeholder: field.placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    spellCheck: false,
  } as const;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{field.label}</Label>
      <div className="flex justify-end">
        <Variables id={node.id} insert={(v) => onChange(text + v)} />
      </div>
      {field.multiline ? (
        <Textarea
          {...shared}
          rows={4}
          className="font-mono text-xs leading-relaxed"
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input {...shared} onChange={(e) => onChange(e.target.value)} />
      )}
      <p id={describedBy} className={error ? "text-[13px] text-destructive" : "text-xs text-muted-foreground"}>
        {error ?? field.hint ?? "Можно вставлять данные: {{input.поле}}, {{trigger.поле}}, {{steps.id.output.поле}}."}
      </p>
    </div>
  );
}

const pretty = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

/**
 * Поле JSON: текст правится свободно, в схему попадает только корректный объект.
 * Внешнее изменение значения (отмена, повтор) заменяет текст поля.
 */
function JsonFieldInput({
  id,
  field,
  value,
  onChange,
}: {
  id: string;
  field: Extract<ConfigField, { kind: "json" }>;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const external = JSON.stringify(value ?? {});
  const [synced, setSynced] = useState(external);
  const [text, setText] = useState(() => pretty(value));
  const [error, setError] = useState<string | null>(null);
  if (external !== synced) {
    setSynced(external);
    setText(pretty(value));
    setError(null);
  }

  function change(next: string) {
    setText(next);
    try {
      const parsed: unknown = JSON.parse(next);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        setError("Нужен JSON-объект в фигурных скобках.");
        return;
      }
      setError(null);
      setSynced(JSON.stringify(parsed));
      onChange(parsed);
    } catch {
      setError("Некорректный JSON. В схему попадёт последнее корректное значение.");
    }
  }

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{field.label}</Label>
      <Textarea
        id={id}
        value={text}
        rows={8}
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => change(event.target.value)}
        className="font-mono text-xs leading-relaxed"
      />
      <p id={`${id}-hint`} className={error ? "text-[13px] text-destructive" : "text-xs text-muted-foreground"}>
        {error ?? field.hint}
      </p>
    </div>
  );
}
