"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useSyncExternalStore } from "react";
import { findGrinder, grinderById, GRINDERS, translateGrind, type Grinder, type ResolvedGrind } from "@propperbrew/shared";
import { useSession, useTRPC } from "@/app/providers";

/**
 * The grinder the visitor brews with, kept in this browser. Until they pick one, the grinder on
 * their profile (if it's one we know) stands in.
 */
const KEY = "propperbrew.grinder";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};
const read = () => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
/** Chosen "no grinder": kept, so the one on their profile doesn't come straight back. */
const NONE = "none";
function choose(id: string) {
  try {
    window.localStorage.setItem(KEY, id || NONE);
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
  listeners.forEach((listener) => listener());
}

function useMyGrinder(): { chosen: string | null; grinder: Grinder | undefined } {
  const chosen = useSyncExternalStore(subscribe, read, () => null);
  const { session } = useSession();
  const trpc = useTRPC();
  const me = useQuery({ ...trpc.me.get.queryOptions(), enabled: !!session && !chosen });
  return { chosen, grinder: chosen ? grinderById(chosen) : findGrinder(me.data?.defaultGrinder) };
}

/** "Your grinder": which grinder to translate recipes' grind settings to. */
export function YourGrinderPicker() {
  const id = useId();
  const { grinder } = useMyGrinder();
  return (
    <div className="field your-grinder">
      <label htmlFor={id} className="eyebrow">
        Your grinder
      </label>
      <select id={id} value={grinder?.id ?? ""} onChange={(e) => choose(e.target.value)}>
        <option value="">Choose your grinder</option>
        {[...GRINDERS]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
      </select>
      <span className="muted">Grind settings are translated to it as a starting point.</span>
    </div>
  );
}

/** A recipe's grind: as written, roughly how fine, and about where that is on your grinder. */
export function GrindDetail({ written, grind }: { written: string; grind: ResolvedGrind | null }) {
  const { grinder: mine } = useMyGrinder();
  if (!grind) return <>{written}</>;
  const onMine = mine && mine.id !== grind.grinderId ? translateGrind(grind.microns, mine) : null;
  return (
    <>
      {written}
      <span className="grind-size">
        About {grind.microns} µm · {grind.band}
      </span>
      {onMine && mine && (
        <span className="grind-yours">
          On your {mine.name}: about {onMine.setting}
          {onMine.outOfRange === "finer" && " (as fine as it goes)"}
          {onMine.outOfRange === "coarser" && " (as coarse as it goes)"}
        </span>
      )}
    </>
  );
}
