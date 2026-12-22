"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RadioIcon, WifiOffIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function AutoRefresh({
  active = true,
  workspace,
  execution,
}: {
  active?: boolean;
  workspace: string;
  execution?: string;
}) {
  const router = useRouter();
  const [online, setOnline] = useState(false);
  useEffect(() => {
    if (!active) return;
    const client = createClient();
    let stopped = false,
      connected = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (stopped || timer || document.visibilityState !== "visible" || !navigator.onLine) return;
      timer = setTimeout(() => {
        timer = undefined;
        router.refresh();
      }, 350);
    };
    const fallback = () => {
      connected = false;
      setOnline(false);
    };
    const channel = client.channel("runs-" + crypto.randomUUID()).on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "executions",
        filter: execution ? "id=eq." + execution : "workspace_id=eq." + workspace,
      },
      update,
    );
    if (execution)
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "step_attempts", filter: "execution_id=eq." + execution },
        update,
      );
    channel.subscribe((status) => {
      if (stopped) return;
      connected = status === "SUBSCRIBED";
      setOnline(connected);
      update();
    });
    // Check again on reconnect and periodically to pick up expiry and queue age.
    let ticks = 0;
    const interval = setInterval(() => {
      if (!connected || ++ticks % 6 === 0) update();
    }, 5000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", fallback);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", fallback);
      void client.removeChannel(channel);
    };
  }, [active, workspace, execution, router]);
  if (!active) return null;
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {online ? (
        <>
          <RadioIcon className="size-4 text-success" />В реальном времени
        </>
      ) : (
        <>
          <WifiOffIcon className="size-4 text-warning" />
          Опрос каждые 5 с
        </>
      )}
    </span>
  );
}
