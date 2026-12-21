"use client";
import { useState, useTransition } from "react";
import { useEditor } from "@/lib/editor/context";
import type { FlowNode } from "@/lib/editor/convert";
import { previewSchedule, type HookInfo } from "@/lib/actions/editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { getPublicEnv } from "@/lib/env";

export function HookDialog({ hook, close }: { hook: HookInfo | null; close: () => void }) {
  if (!hook?.secret) return null;
  const url = getPublicEnv().NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/hook/" + hook.publicId;
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Webhook подключён</DialogTitle>
          <DialogDescription>
            Сохраните секрет сейчас. После закрытия окна его можно только перевыпустить в меню «Ещё действия».
          </DialogDescription>
        </DialogHeader>
        <label className="grid gap-2 text-sm">
          POST · application/json
          <Input readOnly value={url} onFocus={(e) => e.target.select()} />
        </label>
        <label className="grid gap-2 text-sm">
          X-FlowForge-Secret
          <Input readOnly value={hook.secret} onFocus={(e) => e.target.select()} />
        </label>
        <p className="text-sm text-muted-foreground">
          Для каждого нового события передавайте уникальный заголовок Idempotency-Key длиной от 8 до 128 символов.
        </p>
        <Button onClick={close}>Готово</Button>
      </DialogContent>
    </Dialog>
  );
}
export function Schedule({ node }: { node: FlowNode }) {
  const update = useEditor((s) => s.updateNode);
  const [dates, setDates] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const c = node.data.config;
  const days = Array.isArray(c.weekdays) ? c.weekdays : [];
  function set(key: string, v: unknown) {
    update(node.id, { config: { ...c, [key]: v } }, key);
    setDates([]);
    setError("");
  }
  function preview() {
    start(async () => {
      const res = await previewSchedule(c);
      if (!res.ok) return setError(res.message);
      setDates(res.data.dates);
    });
  }
  return (
    <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
      <label className="grid gap-2">
        Местное время
        <Input type="time" value={String(c.time ?? "")} onChange={(e) => set("time", e.target.value)} />
      </label>
      <label className="grid gap-2">
        Часовой пояс
        <Input list="zones" value={String(c.timezone ?? "")} onChange={(e) => set("timezone", e.target.value)} />
      </label>
      <datalist id="zones">
        {["UTC", ...Intl.supportedValuesOf("timeZone")].map((zone) => (
          <option value={zone} key={zone} />
        ))}
      </datalist>
      <div className="flex gap-1">
        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day, i) => (
          <Button
            key={day}
            size="icon-sm"
            variant={days.includes(i + 1) ? "default" : "outline"}
            aria-pressed={days.includes(i + 1)}
            onClick={() => set("weekdays", days.includes(i + 1) ? days.filter((d) => d !== i + 1) : [...days, i + 1])}
          >
            {day}
          </Button>
        ))}
      </div>
      <Button variant="outline" onClick={preview}>
        Ближайшие запуски
      </Button>
      {error && <p className="text-danger">{error}</p>}
      {dates.map((d) => (
        <time className="rounded-lg bg-muted p-2 text-xs" key={d}>
          {new Date(d).toLocaleString("ru-RU", { timeZone: String(c.timezone), dateStyle: "long", timeStyle: "short" })}
        </time>
      ))}
    </fieldset>
  );
}
