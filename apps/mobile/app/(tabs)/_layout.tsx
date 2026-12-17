import { MaterialIcons } from "@expo/vector-icons";
import { router, Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { View, type ColorValue } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/session";
import { useTRPC } from "@/trpc";
import { useBasketSummary } from "@/basket";
import { fonts, useColors } from "@/theme";
import { HeaderIcon } from "@/ui";

type IconName = ComponentProps<typeof MaterialIcons>["name"];
const icon = (name: IconName) =>
  // The tab bar passes our theme's colours, which are plain strings; the icons' types don't take
  // React Native's wider ColorValue.
  function TabIcon({ color }: { color: ColorValue }) {
    return <MaterialIcons name={name} size={24} color={typeof color === "string" ? color : undefined} />;
  };
const scan = () => <HeaderIcon icon="photo-camera" label="Scan a bag" onPress={() => router.push("/scan")} />;
const menu = () => <HeaderIcon icon="menu" label="Menu" onPress={() => router.push("/settings")} />;

/** The bell on Explore, with how many notifications are unread. */
function Bell() {
  const trpc = useTRPC();
  const colors = useColors();
  const { session } = useSession();
  const list = useQuery({ ...trpc.notifications.list.queryOptions(), enabled: !!session, refetchInterval: 60_000 });
  // Signed out: nothing unread, whatever was cached.
  const unread = session ? (list.data?.unread ?? 0) : 0;
  return (
    <View>
      <HeaderIcon icon="notifications-none" label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} onPress={() => router.push("/notifications")} />
      {unread > 0 && (
        <View pointerEvents="none" style={{ position: "absolute", top: 6, right: 6, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.secondary }} />
      )}
    </View>
  );
}

/** The bottom tabs from the Stitch designs: Explore, Journal, Basket (when checkout is on), Profile. */
export default function TabsLayout() {
  const colors = useColors();
  const basket = useBasketSummary();
  return (
    <Tabs
      screenOptions={{
        headerShadowVisible: false,
        headerTitleAlign: "center",
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { fontFamily: fonts.title, color: colors.primary },
        sceneStyle: { backgroundColor: colors.surface },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.outline,
        tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 0, elevation: 0, shadowOpacity: 0 },
        tabBarLabelStyle: { fontFamily: fonts.label, fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
        tabBarBadgeStyle: { backgroundColor: colors.secondaryContainer, color: colors.onSecondaryContainer, fontFamily: fonts.labelBold, fontSize: 10 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Explore",
          headerTitle: "PropperBrew",
          headerTitleStyle: { fontFamily: fonts.headline, fontSize: 20, color: colors.primary },
          headerLeft: scan,
          headerRight: () => <Bell />,
          tabBarIcon: icon("explore"),
          // Named explicitly: otherwise the icon font's glyph ends up in the name.
          tabBarAccessibilityLabel: "Explore",
        }}
      />
      <Tabs.Screen name="journal" options={{ title: "Journal", headerRight: scan, tabBarIcon: icon("menu-book"), tabBarAccessibilityLabel: "Journal" }} />
      <Tabs.Screen
        name="basket"
        options={{
          title: "Basket",
          tabBarIcon: icon("shopping-bag"),
          tabBarBadge: basket.count > 0 ? basket.count : undefined,
          tabBarAccessibilityLabel: `Basket, ${basket.count} ${basket.count === 1 ? "item" : "items"}`,
          // Only where coffees can be bought here. Just the button is hidden: `href: null` would make
          // /basket redirect home, including while we're still finding out if checkout is on.
          tabBarItemStyle: basket.enabled ? undefined : { display: "none" },
        }}
      />
      <Tabs.Screen name="profile" options={{ title: "Profile", headerRight: menu, tabBarIcon: icon("person"), tabBarAccessibilityLabel: "Profile" }} />
    </Tabs>
  );
}
