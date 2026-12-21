"use client";
import { useState, useTransition } from "react";
import { KeyRoundIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import type { Tables } from "@flowforge/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { credentialAction } from "@/lib/actions/editor";
type Item = Tables<"credentials">;
export function Credentials({ items, editable }: { items: Item[]; editable: boolean }) {
  const [selected, edit] = useState<Item | null | undefined>();
  const [pending, start] = useTransition();
  function submit(form: FormData) {
    const name = String(form.get("name") ?? "").trim(),
      secret = String(form.get("secret") ?? "").trim();
    start(async () => {
      const res = await credentialAction(selected ? "update" : "create", selected?.id ?? "", {
        name,
        provider: selected?.provider ?? String(form.get("provider")),
        ...(secret ? { secret } : {}),
      });
      if (!res.ok) return void toast.error(res.message);
      edit(undefined);
      toast.success("Подключение сохранено");
    });
  }
  function run(action: "check" | "delete" | "dependencies" | "update", item: Item) {
    if (action === "delete" && !confirm("Удалить подключение и его секрет из Vault?")) return;
    start(async () => {
      const res = await credentialAction(action, item.id, action === "update" ? { enabled: !item.enabled } : {});
      if (!res.ok) return void toast.error(res.message);
      if (res.data?.workflows) return void toast.info(res.data.workflows.join(", ") || "Нет зависимых процессов");
      toast.success(action === "check" ? "Подключение работает" : "Готово");
    });
  }
  return (
    <section className="grid gap-3">
      {editable && (
        <Button className="justify-self-start" onClick={() => edit(null)}>
          <PlusIcon />
          Добавить подключение
        </Button>
      )}
      {!items.length && (
        <div className="rounded-2xl border border-dashed p-12 text-center">
          <KeyRoundIcon className="mx-auto mb-4 text-primary" />
          <h2 className="text-lg font-semibold">Пока нет подключений</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Подключите GitHub или Telegram. Для теста с имитацией токен не нужен.
          </p>
        </div>
      )}
      {items.map((item) => (
        <article
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4"
          key={item.id}
        >
          <div>
            <h2 className="font-semibold">{item.name}</h2>
            <p className="text-xs text-muted-foreground">
              {item.provider} · {!item.enabled ? "Отключено" : item.last_checked_at ? "Проверено" : "Без проверки"}
            </p>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pending || !item.enabled}
                onClick={() => run("check", item)}
              >
                Проверить
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run("dependencies", item)}>
                Процессы
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => edit(item)}>
                Изменить
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run("update", item)}>
                {item.enabled ? "Отключить" : "Включить"}
              </Button>
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => run("delete", item)}>
                Удалить
              </Button>
            </div>
          )}
        </article>
      ))}
      <Dialog open={selected !== undefined} onOpenChange={() => edit(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected ? "Изменить подключение" : "Новое подключение"}</DialogTitle>
            <DialogDescription>Используйте токен только для выбранного сервиса.</DialogDescription>
          </DialogHeader>
          <form action={submit} className="grid gap-4 text-sm">
            <label className="grid gap-1.5">
              Название
              <Input name="name" required maxLength={80} defaultValue={selected?.name} />
            </label>
            <label className="grid gap-1.5">
              Сервис
              <select
                name="provider"
                className="rounded-lg border bg-card p-2"
                disabled={!!selected}
                defaultValue={selected?.provider}
              >
                <option value="github">GitHub API</option>
                <option value="telegram">Telegram Bot API</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              Токен
              <Input
                type="password"
                name="secret"
                autoComplete="new-password"
                maxLength={4096}
                required={!selected}
                placeholder={selected ? "Оставьте пустым, чтобы сохранить токен" : ""}
              />
            </label>
            <Button disabled={pending}>Сохранить</Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
