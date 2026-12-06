import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { Appearance as NativeAppearance, Platform, useColorScheme } from "react-native";

/** Light or dark, or whatever the phone is set to. Chosen in Settings and kept on this device. */
export type Appearance = "system" | "light" | "dark";
export const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: "system", label: "Match my phone" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const KEY = "propperbrew.appearance";
const isAppearance = (value: unknown): value is Appearance => APPEARANCES.some((a) => a.value === value);

let state = { appearance: "system" as Appearance, loaded: false };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getState = () => state;

function apply(appearance: Appearance) {
  state = { appearance, loaded: true };
  // On a phone, the keyboard, alerts and status bar follow along too. The web has no override; there
  // the screens' own colours are all there is.
  if (Platform.OS !== "web") NativeAppearance.setColorScheme(appearance === "system" ? "unspecified" : appearance);
  listeners.forEach((listener) => listener());
}

AsyncStorage.getItem(KEY)
  .then((saved) => apply(isAppearance(saved) ? saved : "system"))
  .catch(() => apply("system"));

export function setAppearance(appearance: Appearance) {
  apply(appearance);
  AsyncStorage.setItem(KEY, appearance).catch((err) => console.warn("Couldn't save the appearance:", err));
}

/** The chosen appearance, and whether it's been read from the device yet. */
export const useAppearance = () => useSyncExternalStore(subscribe, getState, getState);

/** The scheme to draw in: the chosen one, or the phone's. */
export function useScheme(): "light" | "dark" {
  const { appearance } = useAppearance();
  const system = useColorScheme();
  if (appearance !== "system") return appearance;
  return system === "dark" ? "dark" : "light";
}
