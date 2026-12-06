import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { findGrinder, grinderById, type Grinder } from "@propperbrew/shared";
import { useSession } from "./session";
import { useTRPC } from "./trpc";

/** The grinder they brew with, chosen in Settings and kept on this device. */
const KEY = "propperbrew.grinder";
let chosen: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const changed = (id: string | null) => {
  chosen = id;
  listeners.forEach((listener) => listener());
};

AsyncStorage.getItem(KEY)
  .then((saved) => changed(grinderById(saved) ? saved : null))
  .catch(() => undefined);

export function chooseGrinder(id: string | null) {
  changed(id);
  (id ? AsyncStorage.setItem(KEY, id) : AsyncStorage.removeItem(KEY)).catch((err) => console.warn("Couldn't save your grinder:", err));
}

/** Their grinder: the one chosen here, or else the one on their profile if it's one we know. */
export function useMyGrinder(): { chosen: string | null; grinder: Grinder | undefined } {
  const id = useSyncExternalStore(subscribe, () => chosen, () => chosen);
  const { session } = useSession();
  const trpc = useTRPC();
  const me = useQuery({ ...trpc.me.get.queryOptions(), enabled: !!session && !id });
  return { chosen: id, grinder: grinderById(id) ?? findGrinder(me.data?.defaultGrinder) };
}
