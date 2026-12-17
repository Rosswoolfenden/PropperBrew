import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

let signingOut = false;
/** Signed out on purpose, until they next sign in. */
let signedOutOnPurpose = false;
/** A session was stored on this device at some point (read at start-up, or saved since). */
let hadSession = false;
let droppedUnasked = false;

/** Screens showing "you've been signed out", re-rendered when that changes. */
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
export const onSessionEndedChange = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * AsyncStorage, noticing when a stored session goes away without them signing out (it ran out or
 * was revoked), so the sign-in screen can say so. Done here rather than with an auth event,
 * because that can happen while the client starts up, before anything is listening.
 */
const storage = {
  getItem: async (key: string) => {
    const value = await AsyncStorage.getItem(key);
    if (value && key.endsWith("-auth-token")) {
      hadSession = true;
      changed();
    }
    return value;
  },
  setItem: (key: string, value: string) => {
    if (key.endsWith("-auth-token")) {
      hadSession = true;
      signedOutOnPurpose = false;
      droppedUnasked = false;
      changed();
    }
    return AsyncStorage.setItem(key, value);
  },
  removeItem: (key: string) => {
    if (key.endsWith("-auth-token") && !signingOut) {
      droppedUnasked = true;
      changed();
    }
    return AsyncStorage.removeItem(key);
  },
};

/**
 * Gives up on the auth service after 15 seconds, so signing in says it couldn't connect instead of
 * waiting forever (a phone that can't reach it otherwise just hangs).
 */
const AUTH_TIMEOUT_MS = 15_000;
function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  init?.signal?.addEventListener("abort", () => controller.abort());
  return fetch(input, { ...init, signal: controller.signal })
    .catch((err: unknown) => {
      // In Expo's log, to see why a phone couldn't connect.
      console.warn(`Couldn't reach the auth service at ${String(input).split("?")[0]}:`, err);
      throw err;
    })
    .finally(() => clearTimeout(timer));
}

export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
  {
    auth: { storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout },
  },
);

/** Sign out because they asked to. */
export async function signOut() {
  signingOut = true;
  signedOutOnPurpose = true;
  changed();
  try {
    // This device only: signing out of the app shouldn't sign them out of the website too.
    await supabase.auth.signOut({ scope: "local" });
  } finally {
    signingOut = false;
  }
}

/**
 * Their session ended without them signing out. Asked only when there's no session now, so a
 * session that was once here (or was dropped) and isn't any more ran out.
 */
export const sessionEndedUnasked = () => !signedOutOnPurpose && (droppedUnasked || hadSession);
