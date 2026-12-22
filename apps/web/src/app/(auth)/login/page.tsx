import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Вход в FlowForge</h1>
      <Suspense>
        <LoginForm />
      </Suspense>
    </>
  );
}
