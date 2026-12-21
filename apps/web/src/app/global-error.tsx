"use client";

import "./globals.css";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ru">
      <body className="flex min-h-dvh items-center justify-center p-6 font-sans">
        <div role="alert" className="max-w-md text-center">
          <h1 className="text-lg font-semibold">FlowForge временно недоступен</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Приложение не смогло загрузиться. Проверьте, что локальные сервисы запущены, и повторите попытку.
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Повторить
          </button>
        </div>
      </body>
    </html>
  );
}
