import { useSyncExternalStore } from "react";

const noop = () => () => {};
/**
 * False while rendering on the server and hydrating, true after. For things only the browser knows
 * (like what was in the address when the page loaded), so the first render matches the server's.
 */
export const useMounted = () => useSyncExternalStore(noop, () => true, () => false);
