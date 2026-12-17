import { MaterialCommunityIcons } from "@expo/vector-icons";
import { socialSignInError, socialSignIns, type SocialSignIn as SocialId } from "@propperbrew/shared";
import type { Provider } from "@supabase/supabase-js";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { supabase } from "./supabase";
import { fonts, themed, useColors } from "./theme";

/** The providers set up for the app (see SETUP.md); none, and there are no buttons. */
const PROVIDERS = socialSignIns(process.env.EXPO_PUBLIC_SIGN_IN_PROVIDERS);
const ICONS: Record<SocialId, "google" | "apple"> = { google: "google", apple: "apple" };
const labelOf = (id: string | undefined) => PROVIDERS.find((p) => p.id === id)?.label;

/**
 * Coming back from the provider: the session (or why there isn't one) is in the URL's fragment.
 * Signs in and returns null, or returns what to tell them.
 */
export async function finishSocialSignIn(url: string, via: string | undefined): Promise<string | null> {
  const label = labelOf(via) ?? "that account";
  const hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
  const failed = socialSignInError(hash, label);
  if (failed) return failed;
  const params = new URLSearchParams(hash.slice(1));
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) return `We couldn't sign you in with ${label}. Try again, or use your email.`;
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  return error ? `We couldn't sign you in with ${label}. Try again, or use your email.` : null;
}

/**
 * "Continue with Google / Apple". On a phone it opens in a browser sheet and comes back here; on
 * the web the page goes to the provider and comes back to the sign-in screen (`?via=` says which).
 */
export function SocialSignIn({ onSignedIn, onError }: { onSignedIn: () => void; onError: (text: string | null) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [busy, setBusy] = useState<SocialId | null>(null);
  if (PROVIDERS.length === 0) return null;

  const start = async (p: (typeof PROVIDERS)[number]) => {
    onError(null);
    setBusy(p.id);
    let leaving = false;
    try {
      const redirectTo =
        Platform.OS === "web" ? `${window.location.origin}/sign-in?via=${p.id}` : Linking.createURL("sign-in", { queryParams: { via: p.id } });
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: p.provider as Provider,
        options: { redirectTo, skipBrowserRedirect: Platform.OS !== "web" },
      });
      if (error || !data.url) return onError(`We couldn't start signing in with ${p.label}. Try again, or use your email.`);
      // On the web the page is already on its way: keep the buttons busy.
      if (Platform.OS === "web") {
        leaving = true;
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      // Closed without finishing: nothing to say.
      if (result.type !== "success") return;
      const problem = await finishSocialSignIn(result.url, p.id);
      if (problem) onError(problem);
      else onSignedIn();
    } catch (err) {
      console.warn(`Signing in with ${p.label} failed:`, err);
      onError(`We couldn't sign you in with ${p.label}. Try again, or use your email.`);
    } finally {
      // Whatever happened, the buttons work again (unless the page is leaving for the provider).
      if (!leaving) setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      {PROVIDERS.map((p) => (
        <Pressable
          key={p.id}
          role="button"
          aria-label={`Continue with ${p.label}`}
          disabled={busy !== null}
          onPress={() => start(p)}
          style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }, busy !== null && { opacity: 0.5 }]}
        >
          <MaterialCommunityIcons name={ICONS[p.id]} size={20} color={colors.onSurface} />
          <Text style={styles.label}>{busy === p.id ? `Opening ${p.label}…` : `Continue with ${p.label}`}</Text>
        </Pressable>
      ))}
      <View style={styles.divider}>
        <View style={styles.rule} />
        <Text style={styles.dividerText}>or with email</Text>
        <View style={styles.rule} />
      </View>
    </View>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    wrap: { gap: 12 },
    button: {
      height: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: `${c.outlineVariant}99`,
      backgroundColor: c.surfaceContainerLowest,
    },
    label: { fontFamily: fonts.labelBold, fontSize: 13, letterSpacing: 1.3, textTransform: "uppercase", color: c.onSurface },
    divider: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 8 },
    rule: { flex: 1, height: 1, backgroundColor: `${c.outlineVariant}99` },
    dividerText: { fontFamily: fonts.label, fontSize: 11, letterSpacing: 1.3, textTransform: "uppercase", color: c.outline },
  }),
);
