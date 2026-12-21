import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Вход в FlowForge</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Используйте email и пароль владельца установки.</p>
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="mt-8 text-[13px] text-muted-foreground">
        Открытой регистрации нет. Первого владельца создаёт команда{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">pnpm owner:init</code>, забытый
        пароль сбрасывает{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
          pnpm owner:reset-password
        </code>
        .
      </p>
    </>
  );
}
