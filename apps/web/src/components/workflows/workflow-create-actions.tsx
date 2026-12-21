"use client";

import vip from "../../../../../examples/order-vip.json";
import delay from "../../../../../examples/order-delay.json";
import filter from "../../../../../examples/order-filter.json";
import lead from "../../../../../examples/lead-routing.json";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { LayoutTemplateIcon, FileUpIcon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { createBlankWorkflow, importWorkflow } from "@/lib/actions/editor";

const MAX_IMPORT_BYTES = 512 * 1024;

/** «Новый процесс» и «Импорт JSON»: оба создают выключенный черновик и открывают редактор. */
export function WorkflowCreateActions() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  // До гидратации обработчиков нет: кнопки выключены, чтобы щелчок не пропал.
  const ready = useHydrated() && !pending;

  function createBlank() {
    startTransition(async () => {
      const result = await createBlankWorkflow();
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      router.push(`/workflows/${result.data.id}`);
    });
  }

  function importFile(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error("Файл больше 512 КиБ.");
      return;
    }
    startTransition(async () => {
      const result = await importWorkflow(await file.text(), file.name);
      if (!result.ok) {
        const first = result.issues?.[0]?.message;
        toast.error(first ? `${result.message} ${first}` : result.message);
        return;
      }
      toast.success("Процесс импортирован как черновик", { duration: 1500 });
      router.push(`/workflows/${result.data.id}`);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={!ready}>
            <LayoutTemplateIcon />
            Примеры
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {[vip, filter, delay, lead].map((graph) => (
            <DropdownMenuItem
              key={graph.name}
              onSelect={() => importFile(new File([JSON.stringify(graph)], "example.json"))}
            >
              {graph.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="import-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) importFile(file);
        }}
      />
      <Button type="button" variant="outline" disabled={!ready} onClick={() => fileRef.current?.click()}>
        <FileUpIcon aria-hidden="true" />
        Импорт JSON
      </Button>
      <Button type="button" disabled={!ready} onClick={createBlank}>
        <PlusIcon aria-hidden="true" />
        Новый процесс
      </Button>
    </>
  );
}
