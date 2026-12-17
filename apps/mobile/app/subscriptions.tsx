import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatGbp, intervalLabel, radius } from "@propperbrew/shared";
import { Link, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSession } from "@/session";
import { fonts, themed, useColors } from "@/theme";
import { useTRPC } from "@/trpc";
import { Body, Button, Eyebrow, GUTTER, LoadError, Loading } from "@/ui";

const STATUS = { active: "Active", paused: "Paused", cancelled: "Cancelled", pending: "Setting up" } as const;
/** How long to watch for a new subscription before saying Stripe is slow. */
const CONFIRM_WAIT_MS = 60_000;
const date = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** Your subscriptions: pause, resume or cancel. Checks in while a new one is being confirmed. */
export default function SubscriptionsScreen() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const styles = useStyles();
  const colors = useColors();
  const { session, ready } = useSession();
  const [confirming, setConfirming] = useState<string | null>(null);
  // Just subscribed (from the subscribe screen): check every couple of seconds until Stripe has
  // confirmed it, for up to a minute. Otherwise there's nothing to wait for.
  const { started } = useLocalSearchParams<{ started?: string }>();
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setWaitedTooLong(true), CONFIRM_WAIT_MS);
    return () => clearTimeout(timer);
  }, [started]);
  const mine = useQuery({
    ...trpc.subscriptions.mine.queryOptions(),
    enabled: !!session,
    refetchInterval: (q) => (started && !waitedTooLong && !q.state.data?.some((s) => s.id === started) ? 2000 : false),
  });
  const justStarted = !!started && !!mine.data?.some((s) => s.id === started);
  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.subscriptions.pathKey() });
  const pause = useMutation(trpc.subscriptions.pause.mutationOptions({ onSuccess: refresh }));
  const resume = useMutation(trpc.subscriptions.resume.mutationOptions({ onSuccess: refresh }));
  const cancel = useMutation(trpc.subscriptions.cancel.mutationOptions({ onSuccess: async () => (await refresh(), setConfirming(null)) }));
  const busy = pause.isPending || resume.isPending || cancel.isPending;

  if (!ready || (session && mine.isPending)) return <Loading />;
  if (session && mine.error) return <LoadError what="your subscriptions" onRetry={() => mine.refetch()} />;
  if (!session || !mine.data) {
    return (
      <View style={{ padding: GUTTER }}>
        <Link href="/sign-in" asChild>
          <Button label="Sign in to see your subscriptions" />
        </Link>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.container}>
      {started && !justStarted && (
        <View role="status" style={styles.notice}>
          <Body style={{ fontSize: 15 }}>
            {waitedTooLong ? "Stripe is taking longer than usual to confirm your subscription. Check back in a minute." : "Confirming your subscription…"}
          </Body>
        </View>
      )}
      {mine.data.length === 0 && !started && <Body muted>No subscriptions yet. Subscribe from any coffee from a roaster that sells here.</Body>}
      {mine.data.map((s) => (
        <View key={s.id} role="region" aria-label={s.title} style={styles.card}>
          <View style={styles.head}>
            <Text style={styles.name}>{s.bean.name}</Text>
            <Eyebrow>{STATUS[s.status]}</Eyebrow>
          </View>
          <Body muted style={{ fontSize: 15 }}>
            {s.quantity} × {s.title.split(" · ")[1]} from {s.roaster.name} · {intervalLabel(s.intervalWeeks).toLowerCase()} · {formatGbp(s.pricePence)} each time
          </Body>
          {s.status === "active" && s.nextDeliveryAt && <Body style={{ fontSize: 15 }}>Next one is paid for and sent on {date.format(s.nextDeliveryAt)}.</Body>}
          {s.status === "paused" && (
            <Body style={{ fontSize: 15 }}>
              {s.pausedReason ? `Paused: ${s.pausedReason} Nothing is sent or charged until it's back.` : "Paused: nothing is sent or charged until you resume."}
            </Body>
          )}
          {s.status !== "cancelled" && (
            <View style={{ gap: 8 }}>
              {s.status === "active" ? (
                <Button label="Pause" variant="secondary" disabled={busy} onPress={() => pause.mutate({ id: s.id })} />
              ) : (
                <Button label="Resume" variant="secondary" disabled={busy} onPress={() => resume.mutate({ id: s.id })} />
              )}
              {confirming === s.id ? (
                <>
                  <Button label="Yes, cancel it" disabled={busy} onPress={() => cancel.mutate({ id: s.id })} style={{ backgroundColor: colors.error }} />
                  <Button label="Keep it" variant="text" onPress={() => setConfirming(null)} />
                </>
              ) : (
                <Button label="Cancel subscription" variant="text" onPress={() => setConfirming(s.id)} />
              )}
            </View>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    container: { padding: GUTTER, paddingBottom: 64, gap: 16 },
    card: { gap: 10, padding: 20, borderRadius: radius.xl, backgroundColor: c.surfaceContainerLow },
    head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
    name: { flex: 1, fontFamily: fonts.title, fontSize: 18, color: c.primary },
    notice: { padding: 14, borderRadius: 8, backgroundColor: c.surfaceContainerLow },
  }),
);
