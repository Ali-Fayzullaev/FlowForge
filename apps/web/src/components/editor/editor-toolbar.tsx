"use client";

import {
  ArchiveIcon,
  CheckIcon,
  ChevronLeftIcon,
  CircleAlertIcon,
  CopyPlusIcon,
  DownloadIcon,
  EllipsisIcon,
  ListChecksIcon,
  LoaderCircleIcon,
  PlayIcon,
  Redo2Icon,
  RocketIcon,
  Undo2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogoMark } from "@/components/brand/logo";
import { HookDialog } from "./events";
import { rotateHook, type HookInfo } from "@/lib/actions/editor";
import { TestButton } from "./test-panel";
import { Switch } from "@/components/ui/switch";
import { RunForm } from "@/components/workflows/run-form";
import { changeWorkflowState, createWorkflowCopy, publishWorkflow } from "@/lib/actions/editor";
import { useEditor, useEditorStore } from "@/lib/editor/context";
import { cn } from "@/lib/utils";

export type EditorWorkflowMeta = {
  id: string;
  versionNumber: number | null;
  isActive: boolean;
  triggerType: string | null;
  hasDraftChanges: boolean;
  /** Пример входа из опубликованной версии — её и запускает форма. */
  runSample: string;
};

type Props = {
  workflow: EditorWorkflowMeta;
  flush: () => Promise<boolean>;
  issuesOpen: boolean;
  onToggleIssues: () => void;
  onShowIssues: () => void;
};

export function EditorToolbar({ workflow, flush, issuesOpen, onToggleIssues, onShowIssues }: Props) {
  const store = useEditorStore();
  const router = useRouter();
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const issueCount = useEditor((s) => s.issues.length);
  const version = useEditor((s) => s.version);
  const [publishedAt, setPublishedAt] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [busy, startTransition] = useTransition();
  const [hook, setHook] = useState<HookInfo | null>(null);
  const [runOpen, setRunOpen] = useState(false);

  const published = workflow.versionNumber !== null;
  const unpublished = publishedAt === null ? workflow.hasDraftChanges || version > 0 : version !== publishedAt;
  const canRun = published && workflow.isActive && workflow.triggerType === "manual";

  async function publish() {
    if (store.getState().issues.length > 0) {
      onShowIssues();
      toast.error("Исправьте замечания перед публикацией.");
      return;
    }
    setPublishing(true);
    try {
      if (!(await flush())) {
        toast.error("Не удалось сохранить черновик перед публикацией.");
        return;
      }
      const atVersion = store.getState().version;
      const result = await publishWorkflow(workflow.id, store.getState().revision);
      if (!result.ok) {
        if (result.issues?.length) {
          store.getState().setIssues(result.issues);
          onShowIssues();
        }
        toast.error(result.message);
        return;
      }
      if (result.data.secret) setHook(result.data);
      setPublishedAt(atVersion);
      toast.success(
        result.data.duplicate ? "Эта версия уже опубликована" : `Опубликована версия ${result.data.number}`,
      );
      router.refresh();
    } finally {
      setPublishing(false);
    }
  }

  function setActive(active: boolean) {
    startTransition(async () => {
      const result = await changeWorkflowState(workflow.id, active ? "activate" : "deactivate");
      if (result.ok && result.data.secret) setHook(result.data);
      if (result.ok) toast.success(active ? "Процесс включён" : "Процесс выключен");
      else toast.error(result.message);
    });
  }

  function archive() {
    startTransition(async () => {
      await flush();
      const result = await changeWorkflowState(workflow.id, "archive");
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("Процесс перенесён в архив");
      router.push("/workflows");
    });
  }

  function copy() {
    startTransition(async () => {
      const { name, graph } = store.getState();
      const result = await createWorkflowCopy(name, graph());
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("Копия создана");
      router.push(`/workflows/${result.data.id}`);
    });
  }

  function exportJson() {
    startTransition(async () => {
      if (!(await flush())) {
        toast.error("Сначала нужно сохранить черновик.");
        return;
      }
      // Файл отдаёт обработчик маршрута с Content-Disposition: attachment, страница остаётся открытой.
      const link = document.createElement("a");
      link.href = `/workflows/${workflow.id}/export`;
      link.download = "";
      link.click();
    });
  }

  return (
    <header className="flex min-h-14 flex-wrap py-2 shrink-0 items-center gap-2 border-b bg-background px-3">
      <Link href="/dashboard" aria-label="FlowForge" className="mr-1">
        <LogoMark />
      </Link>
      <Button asChild variant="ghost" size="sm">
        <Link href="/workflows">
          <ChevronLeftIcon aria-hidden="true" />
          Процессы
        </Link>
      </Button>
      <span className="h-5 w-px bg-border" aria-hidden="true" />
      <NameInput />
      <SaveIndicator onRetry={() => void flush()} />

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={undo}
          disabled={!canUndo}
          aria-label="Отменить"
          title="Отменить (Ctrl+Z)"
        >
          <Undo2Icon aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={redo}
          disabled={!canRedo}
          aria-label="Повторить"
          title="Повторить (Ctrl+Shift+Z)"
        >
          <Redo2Icon aria-hidden="true" />
        </Button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />

        <Button
          type="button"
          variant={issuesOpen ? "secondary" : "ghost"}
          size="sm"
          onClick={onToggleIssues}
          aria-pressed={issuesOpen}
        >
          {issueCount > 0 ? (
            <CircleAlertIcon className="text-destructive" aria-hidden="true" />
          ) : (
            <ListChecksIcon aria-hidden="true" />
          )}
          Проверить
          {issueCount > 0 ? (
            <span className="rounded-full bg-destructive/10 px-1.5 text-xs font-medium text-destructive">
              {issueCount}
            </span>
          ) : null}
        </Button>

        {published ? (
          <label className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground">
            <Switch
              checked={workflow.isActive}
              onCheckedChange={setActive}
              disabled={busy}
              aria-label="Процесс включён"
            />
            {workflow.isActive ? "Включён" : "Выключен"}
          </label>
        ) : null}

        <TestButton />
        {canRun ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setRunOpen(true)}>
            <PlayIcon aria-hidden="true" />
            Запустить
          </Button>
        ) : null}

        <Button type="button" size="sm" onClick={publish} disabled={publishing || !unpublished}>
          {publishing ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden="true" />
          ) : (
            <RocketIcon aria-hidden="true" />
          )}
          {publishing
            ? "Публикуем…"
            : unpublished
              ? "Опубликовать"
              : `Версия ${workflow.versionNumber ?? ""} опубликована`}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Ещё действия" disabled={busy}>
              <EllipsisIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {workflow.triggerType === "webhook" && workflow.isActive && (
              <DropdownMenuItem
                onSelect={() => {
                  if (window.confirm("Заменить секрет? Старый перестанет работать сразу."))
                    startTransition(async () => {
                      const res = await rotateHook(workflow.id);
                      if (res.ok) setHook(res.data);
                      else toast.error(res.message);
                    });
                }}
              >
                Перевыпустить секрет Webhook
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={exportJson}>
              <DownloadIcon aria-hidden="true" />
              Экспорт в JSON
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={copy}>
              <CopyPlusIcon aria-hidden="true" />
              Сделать копию
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={archive}>
              <ArchiveIcon aria-hidden="true" />В архив
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <HookDialog hook={hook} close={() => setHook(null)} />
      <Dialog open={runOpen} onOpenChange={setRunOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Запустить вручную</DialogTitle>
            <DialogDescription>
              Выполнится опубликованная версия {workflow.versionNumber}
              {unpublished ? ". Неопубликованные правки в запуск не попадут" : ""}.
            </DialogDescription>
          </DialogHeader>
          <RunForm workflowId={workflow.id} sample={workflow.runSample} disabled={false} />
        </DialogContent>
      </Dialog>
    </header>
  );
}

/** Название процесса: правится на месте, применяется по Enter или при уходе с поля. */
function NameInput() {
  const name = useEditor((s) => s.name);
  const rename = useEditor((s) => s.rename);
  const [draft, setDraft] = useState(name);
  const [synced, setSynced] = useState(name);
  if (name !== synced) {
    setSynced(name);
    setDraft(name);
  }

  function commit() {
    const value = draft.trim();
    if (value && value.length <= 80) rename(value);
    else setDraft(name);
  }

  return (
    <input
      value={draft}
      maxLength={80}
      aria-label="Название процесса"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(name);
          event.currentTarget.blur();
        }
      }}
      className="h-8 min-w-0 w-64 max-w-72 truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-medium outline-none hover:border-border focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
    />
  );
}

function SaveIndicator({ onRetry }: { onRetry: () => void }) {
  const state = useEditor((s) => s.saveState);
  const error = useEditor((s) => s.saveError);
  const label = {
    saved: "Сохранено",
    dirty: "Сохраняем…",
    saving: "Сохраняем…",
    error: "Не удалось сохранить",
    conflict: "Конфликт версий",
  }[state];

  return (
    <span
      role="status"
      data-testid="save-status"
      className={cn(
        "flex items-center gap-1.5 text-xs whitespace-nowrap",
        state === "error" || state === "conflict" ? "text-destructive" : "text-muted-foreground",
      )}
      title={error ?? undefined}
    >
      {state === "saved" ? <CheckIcon className="size-3.5" aria-hidden="true" /> : null}
      {state === "saving" || state === "dirty" ? (
        <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" />
      ) : null}
      {state === "error" || state === "conflict" ? <CircleAlertIcon className="size-3.5" aria-hidden="true" /> : null}
      {label}
      {state === "error" ? (
        <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onRetry}>
          Повторить
        </Button>
      ) : null}
    </span>
  );
}
