"use client";
import { createContext, useContext, useState, useEffect, useTransition, type ReactNode } from "react";
import { FlaskConicalIcon, ChevronUpIcon, ChevronDownIcon, ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { isFinalStatus, executionDetailsSchema, type ExecutionDetails } from "@flowforge/contracts";
import { getNodeDescriptor } from "@flowforge/node-catalog";
import { useEditorStore, useEditor } from "@/lib/editor/context";
import { testDraft } from "@/lib/actions/editor";
import { parseRunInput } from "@/lib/workflows/run-input";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { JsonView } from "@/components/json-view";
import { ExecutionStatusBadge } from "@/components/executions/execution-status";
import { ExecutionControls } from "@/components/executions/execution-controls";
import { nodeLabel } from "@/components/workflows/node-meta";
import { cn } from "@/lib/utils";

type TestState = { result: ExecutionDetails | null; flush: () => Promise<boolean>; start: (id: string) => void };
export const TestContext = createContext<TestState>({ result: null, flush: async () => false, start: () => {} });
export function TestProvider({ children, flush }: { children: ReactNode; flush: TestState["flush"] }) {
  const [id, setId] = useState("");
  const [result, setResult] = useState<ExecutionDetails | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [error, setError] = useState(false);
  const select = useEditor((s) => s.selectOnly);
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const { data, error } = await createClient().rpc("get_execution_details", { p_execution_id: id });
      if (stopped) return;
      const parsed = executionDetailsSchema.safeParse(data);
      setError(!!error || !parsed.success);
      if (parsed.success) {
        setResult(parsed.data);
        if (isFinalStatus(parsed.data.status)) return;
      }
      timer = setTimeout(poll, error ? 5000 : 1000);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <TestContext
      value={{
        result,
        flush,
        start: (next) => {
          setResult(null);
          setError(false);
          setExpanded(true);
          setId(next);
        },
      }}
    >
      {children}
      {id && (
        <section aria-label="Результат теста" className="max-h-[34vh] shrink-0 overflow-auto border-t bg-card">
          <div className="sticky top-0 z-10 flex items-center gap-3 border-b bg-card px-4 py-2 text-sm">
            <Button size="sm" variant="ghost" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
              {expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}Тест · {id.slice(0, 8)}
            </Button>
            {result && <ExecutionStatusBadge status={result.status} />}
            {result?.outcome === "filtered" && <span>Отфильтровано</span>}
            {error && <span role="alert">Не удалось обновить результат. Повторяем…</span>}
            <Link className="ml-auto inline-flex items-center gap-2 text-primary" href={`/executions/${id}`}>
              Открыть журнал <ExternalLinkIcon className="size-4" />
            </Link>
            {result && !isFinalStatus(result.status) && <ExecutionControls execution={result} />}
          </div>
          {expanded && result && (
            <div className="flex gap-3 overflow-x-auto p-3">
              {result.attempts.map((a) => (
                <div
                  key={a.id}
                  className={cn(
                    "min-w-56 flex-1 rounded-xl border px-3 py-2 text-xs",
                    a.errorCode ? "border-danger/40 bg-danger/5" : "bg-muted/20",
                  )}
                >
                  <button
                    className="mb-1 flex w-full items-center justify-between gap-2 font-medium"
                    onClick={() => select(a.nodeId)}
                  >
                    {a.seq} · {nodeLabel(a.nodeType)}
                    <span className={a.errorCode ? "text-danger" : "text-success"}>
                      {a.errorCode ??
                        { true: "Да", false: "Нет", pass: "Проходит", filtered: "Отфильтровано" }[a.port ?? ""] ??
                        (a.status === "running" ? "В работе" : "Готово")}
                    </span>
                  </button>
                  {a.errorMessage && <p>{a.errorMessage}</p>}
                  {typeof a.note?.message === "string" && <p className="mb-1 break-all">{a.note.message}</p>}
                  <details>
                    <summary className="cursor-pointer text-muted-foreground">Вход и результат</summary>
                    <JsonView value={a.input} />
                    <JsonView value={a.output} />
                  </details>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </TestContext>
  );
}
const pretty = (value: unknown) => JSON.stringify(value ?? {}, null, 2);
export function TestButton({ nodeId }: { nodeId?: string }) {
  const { result, flush, start } = useContext(TestContext);
  const store = useEditorStore();
  const [pending, begin] = useTransition();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [fixtures, setFixtures] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const nodes = useEditor((s) => s.nodes);
  const external = nodes.filter((n) => (!nodeId || nodeId === n.id) && ["http", "telegram"].includes(n.data.type));
  useEffect(() => {
    if (nodeId) return;
    const source = new URLSearchParams(window.location.search).get("testFrom");
    if (!source) return;
    let current = true;
    void createClient()
      .rpc("get_execution_details", { p_execution_id: source })
      .then(({ data }) => {
        if (!current) return;
        const run = executionDetailsSchema.safeParse(data).data;
        if (!run || run.workflowId !== store.getState().workflowId || run.trigger == null) {
          setError("Данные запуска уже недоступны.");
        } else setText(pretty(run.trigger));
        setKey(crypto.randomUUID());
        setLive(false);
        setOpen(true);
      });
    return () => {
      current = false;
    };
  }, [nodeId, store]);
  function show() {
    setLive(false);
    const { nodes, edges } = store.getState();
    const node = nodes.find((n) => n.id === nodeId);
    const trigger = nodes.find((n) => ["manual", "schedule", "webhook"].includes(n.data.type));
    const sample = trigger?.data.config.sample ?? (trigger ? getNodeDescriptor(trigger.data.type)?.sampleInput : {});
    const previous = edges.find((e) => e.target === nodeId)?.source;
    const outputs = Object.fromEntries(
      (result?.attempts ?? []).filter((a) => a.output != null).map((a) => [a.nodeId, a.output]),
    );
    setText(
      pretty(
        node
          ? (outputs[previous ?? ""] ??
              (sample && Object.keys(sample).length ? sample : getNodeDescriptor(node.data.type)?.sampleInput))
          : sample,
      ),
    );
    setFixtures(pretty(outputs));
    setError("");
    setKey(crypto.randomUUID());
    setOpen(true);
  }
  function submit() {
    const input = parseRunInput(text),
      examples = parseRunInput(fixtures);
    if (!input.ok) return setError(input.message);
    if (!examples.ok) return setError(examples.message);
    if (live && !window.confirm("Выполнить реальную отправку по указанным адресам? Действие нельзя отменить.")) return;
    begin(async () => {
      try {
        if (!(await flush())) return setError("Сначала сохраните изменения.");
        const state = store.getState();
        const response = await testDraft(
          state.workflowId,
          state.revision,
          input.value,
          nodeId,
          nodeId ? examples.value : {},
          key,
          live,
        );
        if (!response.ok) return setError(response.message);
        setOpen(false);
        start(response.data.executionId);
      } catch {
        setError("Нет связи с сервером. Повторите запрос.");
      }
    });
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={show}>
        <FlaskConicalIcon />
        {nodeId ? "Проверить шаг" : "Тест"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{nodeId ? "Тест шага · " + nodeId : "Тест черновика"}</DialogTitle>
            <DialogDescription>
              {nodeId
                ? "Выполнится только выбранный блок."
                : "Тест сохранит черновик. Опубликованная версия останется прежней."}
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-2 text-sm">
            Входной JSON
            <Textarea
              rows={7}
              className="font-mono text-xs"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setKey(crypto.randomUUID());
              }}
            />
          </label>
          {result?.trigger != null && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setText(pretty(result.trigger));
                setKey(crypto.randomUUID());
              }}
            >
              Взять вход последнего теста
            </Button>
          )}
          {nodeId && (
            <label className="grid gap-2 text-sm">
              Результаты по ID предыдущих шагов
              <Textarea
                className="font-mono text-xs"
                value={fixtures}
                onChange={(e) => {
                  setFixtures(e.target.value);
                  setKey(crypto.randomUUID());
                }}
              />
            </label>
          )}
          {external.length > 0 && (
            <div className="grid gap-2 rounded-xl border p-3 text-xs">
              {external.map(({ id, data: { type, config } }) => (
                <div key={id} className="break-all">
                  <b>
                    {type === "telegram"
                      ? "Telegram · " + config.chatId
                      : config.method + " " + config.service + config.path}
                  </b>
                  <p>
                    {type === "telegram"
                      ? String(config.text)
                      : JSON.stringify({ params: config.params, body: config.body })}
                  </p>
                </div>
              ))}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={live}
                  onChange={(e) => {
                    setLive(e.target.checked);
                    setKey(crypto.randomUUID());
                  }}
                />
                Реальная отправка только в этом тесте
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button onClick={submit} disabled={pending}>
            {pending ? "Отправляем…" : "Запустить тест"}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
