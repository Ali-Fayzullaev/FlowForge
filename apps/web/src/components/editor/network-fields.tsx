"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { endpoints } from "@flowforge/node-catalog";
import { useEditor } from "@/lib/editor/context";
import { createClient } from "@/lib/supabase/client";
import { getPublicEnv } from "@/lib/env";
import type { FlowNode } from "@/lib/editor/convert";
import { Input } from "@/components/ui/input";
const select = "w-full rounded-lg border bg-background p-2 text-sm";
export function NetworkFields({ node }: { node: FlowNode }) {
  const update = useEditor((s) => s.updateNode);
  const { config: c, type } = node.data;
  const service = type === "telegram" ? "telegram" : c.service === "receiver" ? "receiver" : "github";
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);
  const local = ["localhost", "127.0.0.1"].includes(new URL(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).hostname);
  useEffect(() => {
    let closed = false;
    if (service !== "receiver")
      void createClient()
        .from("credentials")
        .select("id,name")
        .eq("provider", service)
        .eq("enabled", true)
        .then(({ data }) => {
          if (!closed) setItems(data ?? []);
        });
    return () => {
      closed = true;
    };
  }, [service]);
  function set(changes: Record<string, unknown>) {
    update(node.id, { config: { ...c, ...changes } }, Object.keys(changes)[0]!);
  }
  return (
    <div className="grid min-w-0 gap-3 rounded-xl border bg-card p-3 text-sm">
      {service === "telegram" ? (
        <label className="grid gap-1.5">
          ID чата
          <Input value={String(c.chatId ?? "")} onChange={(ev) => set({ chatId: ev.target.value })} />
        </label>
      ) : (
        <>
          <label className="grid gap-1.5">
            Сервис
            <select
              className={select}
              value={service}
              onChange={(ev) =>
                set({
                  service: ev.target.value,
                  path: ev.target.value === "github" ? "/user" : "/ok",
                  method: "GET",
                  credentialId: undefined,
                  credentialName: undefined,
                })
              }
            >
              <option value="github">GitHub API</option>
              {local && <option value="receiver">Локальный приёмник</option>}
            </select>
          </label>
          <label className="grid gap-1.5">
            Запрос
            <select
              className={select}
              value={c.method + " " + c.path}
              onChange={(ev) => {
                const [method, path] = ev.target.value.split(" ");
                set({ method, path });
              }}
            >
              {Object.entries(endpoints[service]).map(([key, title]) => (
                <option key={key} value={key}>
                  {key} · {title}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {service !== "receiver" && (
        <>
          <label className="grid gap-1.5">
            Подключение
            <select
              className={select}
              value={String(c.credentialId ?? "")}
              onChange={(ev) => {
                const item = items.find((i) => i.id === ev.target.value);
                set({ credentialId: item?.id, credentialName: item?.name });
              }}
            >
              <option value="">Только имитация</option>
              {items.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <Link href="/credentials" target="_blank" className="text-xs text-primary">
            Управление подключениями ↗
          </Link>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        Тест использует имитацию. Для реального запроса потребуется отдельное подтверждение.
      </p>
    </div>
  );
}
