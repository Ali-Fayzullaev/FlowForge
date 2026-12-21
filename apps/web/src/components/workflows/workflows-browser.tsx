"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyPlusIcon,
  DownloadIcon,
  EllipsisIcon,
  PencilIcon,
  SearchIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/states/empty-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TRIGGER_LABELS, WorkflowStateBadge } from "@/components/workflows/workflow-card";
import { changeWorkflowState, duplicateWorkflow, renameWorkflow } from "@/lib/actions/editor";
import type { WorkflowSummary } from "@/lib/data/workflows";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { filterWorkflows, type WorkflowFilter, type WorkflowSort } from "@/lib/workflows/filter";

const FILTERS: { value: WorkflowFilter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "active", label: "Включённые" },
  { value: "inactive", label: "Выключенные" },
  { value: "draft", label: "Черновики" },
  { value: "archived", label: "Архив" },
];

type Props = { workflows: WorkflowSummary[]; archived: WorkflowSummary[]; timezone: string; canEdit: boolean };

export function WorkflowsBrowser({ workflows, archived, timezone, canEdit }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<WorkflowFilter>("all");
  const [sort, setSort] = useState<WorkflowSort>("updated-desc");
  const [renaming, setRenaming] = useState<WorkflowSummary | null>(null);
  const source = filter === "archived" ? archived : workflows;
  const visible = filterWorkflows(source, { query, filter, sort });

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Найти по названию"
            aria-label="Найти процесс по названию"
            className="pl-8"
          />
        </div>
        <Select value={sort} onValueChange={(value) => setSort(value as WorkflowSort)}>
          <SelectTrigger className="sm:w-48" aria-label="Порядок">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="updated-desc">Сначала изменённые</SelectItem>
            <SelectItem value="updated-asc">Сначала давние</SelectItem>
            <SelectItem value="name">По названию</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div role="tablist" aria-label="Состояние" className="flex flex-wrap gap-1">
        {FILTERS.map((f) => {
          const count = filterWorkflows(f.value === "archived" ? archived : workflows, {
            query: "",
            filter: f.value,
            sort,
          }).length;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                filter === f.value ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
              <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={filter === "archived" ? ArchiveIcon : WorkflowIcon}
          title={
            source.length === 0 ? (filter === "archived" ? "Архив пуст" : "Процессов пока нет") : "Ничего не найдено"
          }
          description={
            source.length === 0
              ? filter === "archived"
                ? "Сюда попадают процессы, перенесённые в архив. Их можно восстановить."
                : canEdit
                  ? "Создайте процесс с нуля или импортируйте JSON-схему."
                  : "Процессы появятся, когда их создаст редактор или владелец."
              : "Измените запрос или фильтр."
          }
        />
      ) : (
        <ul className="grid gap-2" aria-label="Список процессов">
          {visible.map((workflow) => (
            <WorkflowRow
              key={workflow.id}
              workflow={workflow}
              timezone={timezone}
              canEdit={canEdit}
              onRename={() => setRenaming(workflow)}
            />
          ))}
        </ul>
      )}

      <RenameDialog workflow={renaming} onClose={() => setRenaming(null)} />
    </div>
  );
}

function WorkflowRow({
  workflow,
  timezone,
  canEdit,
  onRename,
}: {
  workflow: WorkflowSummary;
  timezone: string;
  canEdit: boolean;
  onRename: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const archived = workflow.archivedAt !== null;
  const published = workflow.versionNumber !== null;

  function setArchived(next: boolean) {
    startTransition(async () => {
      const result = await changeWorkflowState(workflow.id, next ? "archive" : "restore");
      if (result.ok) toast.success(next ? "Процесс перенесён в архив" : "Процесс восстановлен");
      else toast.error(result.message);
    });
  }

  function copy() {
    startTransition(async () => {
      const result = await duplicateWorkflow(workflow.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("Копия создана");
      router.push(`/workflows/${result.data.id}`);
    });
  }

  return (
    <li className={cn("flex items-center gap-2 rounded-xl border bg-card pr-2", pending && "opacity-60")}>
      <Link
        href={`/workflows/${workflow.id}`}
        className="flex min-w-0 flex-1 flex-col gap-1 rounded-l-xl p-4 outline-none hover:bg-muted/30 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{workflow.name}</span>
          {archived ? (
            <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset">
              В архиве
            </span>
          ) : (
            <WorkflowStateBadge isActive={workflow.isActive} published={published} />
          )}
          {!archived && published && workflow.hasDraftChanges ? (
            <span className="text-xs text-muted-foreground">есть неопубликованные правки</span>
          ) : null}
        </span>
        <span className="truncate text-[13px] text-muted-foreground">
          {workflow.triggerType ? (TRIGGER_LABELS[workflow.triggerType] ?? workflow.triggerType) : "Не опубликован"}
          {published ? ` · версия ${workflow.versionNumber}` : ""}
          {` · изменён ${formatDateTime(workflow.updatedAt, timezone)}`}
        </span>
      </Link>
      {canEdit ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              aria-label={`Действия с процессом «${workflow.name}»`}
            >
              <EllipsisIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {archived ? (
              <DropdownMenuItem onSelect={() => setArchived(false)}>
                <ArchiveRestoreIcon aria-hidden="true" />
                Восстановить
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onSelect={onRename}>
                  <PencilIcon aria-hidden="true" />
                  Переименовать
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={copy}>
                  <CopyPlusIcon aria-hidden="true" />
                  Сделать копию
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={`/workflows/${workflow.id}/export`} download>
                    <DownloadIcon aria-hidden="true" />
                    Экспорт в JSON
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setArchived(true)}>
                  <ArchiveIcon aria-hidden="true" />В архив
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );
}

function RenameDialog({ workflow, onClose }: { workflow: WorkflowSummary | null; onClose: () => void }) {
  return (
    <Dialog open={workflow !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        {workflow ? <RenameForm key={workflow.id} workflow={workflow} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ workflow, onDone }: { workflow: WorkflowSummary; onDone: () => void }) {
  const id = useId();
  const [name, setName] = useState(workflow.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) {
      setError("Введите название.");
      return;
    }
    startTransition(async () => {
      const result = await renameWorkflow(workflow.id, workflow.revision, value);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success("Название сохранено");
      onDone();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Переименовать процесс</DialogTitle>
        <DialogDescription>Название видно в списке, истории запусков и уведомлениях.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor={id}>Название</Label>
        <Input
          id={id}
          value={name}
          maxLength={80}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        {error ? (
          <p id={`${id}-error`} className="text-[13px] text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Отмена
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Сохраняем…" : "Сохранить"}
        </Button>
      </DialogFooter>
    </form>
  );
}
