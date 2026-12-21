"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createWorkflowCopy, loadDraft } from "@/lib/actions/editor";
import { useEditor, useEditorStore } from "@/lib/editor/context";

/**
 * Конфликт ревизий (ТЗ, сценарий A05): схему сохранили в другой вкладке.
 * Молча перезаписывать нельзя — пользователь выбирает, что делать со своей версией.
 */
export function ConflictDialog() {
  const store = useEditorStore();
  const open = useEditor((s) => s.saveState === "conflict");
  const message = useEditor((s) => s.saveError);
  const router = useRouter();
  const [pending, setPending] = useState<"load" | "copy" | null>(null);

  async function loadFresh() {
    setPending("load");
    const result = await loadDraft(store.getState().workflowId);
    setPending(null);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    store.getState().resetFrom(result.data.graph, result.data.revision, result.data.name);
    toast.success("Загружена свежая версия");
  }

  async function saveCopy() {
    setPending("copy");
    const { name, graph } = store.getState();
    const result = await createWorkflowCopy(name, graph());
    if (!result.ok) {
      setPending(null);
      toast.error(result.message);
      return;
    }
    toast.success("Ваша версия сохранена копией");
    router.push(`/workflows/${result.data.id}`);
  }

  return (
    <Dialog open={open}>
      <DialogContent
        className="sm:max-w-md"
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Схему изменили в другой вкладке</DialogTitle>
          <DialogDescription>
            {message ?? "Пока вы редактировали, схему сохранили в другом месте."} Ваши последние правки не сохранены.
            Загрузите свежую версию или сохраните свою отдельным процессом.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={saveCopy} disabled={pending !== null}>
            {pending === "copy" ? "Сохраняем…" : "Сохранить мою копию"}
          </Button>
          <Button type="button" onClick={loadFresh} disabled={pending !== null}>
            {pending === "load" ? "Загружаем…" : "Загрузить свежую версию"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
