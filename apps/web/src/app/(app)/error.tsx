"use client";

import { ErrorState } from "@/components/states/error-state";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState onRetry={reset} digest={error.digest} />;
}
