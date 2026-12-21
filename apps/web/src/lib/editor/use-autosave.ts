"use client";

import { useCallback, useEffect, useRef } from "react";
import { saveDraft } from "@/lib/actions/editor";
import type { EditorStore } from "./store";

export const AUTOSAVE_DELAY_MS = 800;

/**
 * Автосохранение черновика через 800 мс после последней правки (ТЗ 4.1).
 * В полёте одно сохранение; правки, сделанные во время запроса, уходят следующим.
 * После конфликта ревизий сохранение останавливается до решения пользователя.
 */
export function useAutosave(store: EditorStore) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);

  const saveOnce = useCallback(async (): Promise<boolean> => {
    while (inFlight.current) await inFlight.current;
    const state = store.getState();
    if (state.saveState === "conflict") return false;
    if (state.version === state.savedVersion) return true;

    const version = state.version;
    state.markSaving(version);
    const request = (async () => {
      try {
        const result = await saveDraft({
          workflowId: state.workflowId,
          expectedRevision: state.revision,
          name: state.name,
          graph: state.graph(),
        });
        if (result.ok) {
          store.getState().markSaved(version, result.data.revision);
          return true;
        }
        store.getState().markSaveFailed(result.message, result.code === "REVISION_CONFLICT");
        return false;
      } catch {
        store.getState().markSaveFailed("Нет связи с сервером.", false);
        return false;
      }
    })();
    inFlight.current = request;
    try {
      return await request;
    } finally {
      inFlight.current = null;
    }
  }, [store]);

  /** Сохраняет сразу и ждёт, пока на сервере не окажется последняя правка. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    let ok = await saveOnce();
    while (ok && store.getState().version !== store.getState().savedVersion) ok = await saveOnce();
    return ok;
  }, [saveOnce, store]);

  useEffect(() => {
    const unsubscribe = store.subscribe((state, prev) => {
      if (state.version === prev.version || state.version === state.savedVersion) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void saveOnce();
      }, AUTOSAVE_DELAY_MS);
    });

    const warn = (event: BeforeUnloadEvent) => {
      const { version, savedVersion } = store.getState();
      if (version !== savedVersion) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);

    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", warn);
      // Переход внутри приложения: несохранённое уходит на сервер без ожидания.
      if (timer.current) clearTimeout(timer.current);
      const { version, savedVersion } = store.getState();
      if (version !== savedVersion) void saveOnce();
    };
  }, [saveOnce, store]);

  return { flush };
}
