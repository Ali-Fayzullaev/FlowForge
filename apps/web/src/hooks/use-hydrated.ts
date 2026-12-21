import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** true после гидратации. До неё формы с клиентским action отправить нельзя. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
