import { useFonts } from "expo-font";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform, Text } from "react-native";
import { enableScreens } from "react-native-screens";
import { useAppearance, useScheme } from "@/appearance";
import { fontAssets, fonts, useColors } from "@/theme";
import { PushRegistration } from "@/push";
import { ApiProvider } from "@/trpc";
import { HeaderIcon } from "@/ui";

const BRAND = "PropperBrew";

SplashScreen.preventAutoHideAsync();

// On the web, SDK 58's tab view leaves the tabs you've left on the page behind the current one,
// where screen readers still find them. With screens enabled they're hidden, as before.
if (Platform.OS === "web") enableScreens(true);

export default function RootLayout() {
  const colors = useColors();
  const scheme = useScheme();
  // Read before the first screen, so a chosen appearance doesn't flash the other one first.
  const { loaded: appearanceLoaded } = useAppearance();
  // Fall back to system fonts rather than hang on the splash screen if loading fails.
  const [loaded, error] = useFonts(fontAssets);

  useEffect(() => {
    if ((loaded || error) && appearanceLoaded) SplashScreen.hideAsync();
  }, [loaded, error, appearanceLoaded]);

  if ((!loaded && !error) || !appearanceLoaded) return null;

  return (
    <ApiProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <PushRegistration />
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerTitleAlign: "center",
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.primary,
          headerTitleStyle: { fontFamily: fonts.title, color: colors.primary },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: colors.surface },
        }}
      >
        {/* Explore, Journal, Basket and Profile; everything else opens on top of them. */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: BRAND }} />
        <Stack.Screen name="scan" options={{ title: "Scan a bag", presentation: "modal" }} />
        <Stack.Screen name="search" options={{ title: "Search" }} />
        <Stack.Screen name="user/[username]" options={{ title: BRAND }} />
        <Stack.Screen name="checkout" options={{ title: "Checkout" }} />
        <Stack.Screen name="order/[id]" options={{ title: "Your order", headerBackVisible: false }} />
        <Stack.Screen name="orders" options={{ title: "Your orders" }} />
        <Stack.Screen name="account" options={{ title: "Account" }} />
        <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
        <Stack.Screen name="subscribe" options={{ title: "Subscribe" }} />
        <Stack.Screen name="subscriptions" options={{ title: "Subscriptions" }} />
        <Stack.Screen
          name="brew/new"
          options={{ title: "Journal", presentation: "modal", headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} /> }}
        />
        <Stack.Screen name="brew/[id]" options={{ title: "Journal" }} />
        <Stack.Screen
          name="roaster-review/[slug]"
          options={{ title: BRAND, presentation: "modal", headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} /> }}
        />
        <Stack.Screen
          name="forgot-password"
          options={{
            title: "Reset password",
            // Opened from the sign-in modal, so it has to be one too to show on top.
            presentation: "modal",
            headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} />,
          }}
        />
        <Stack.Screen
          name="sign-in"
          options={{
            title: "Sign in",
            presentation: "modal",
            headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} />,
            headerTitle: () => (
              <Text style={{ fontFamily: fonts.title, fontSize: 18, letterSpacing: 4, color: colors.primary }}>
                {BRAND.toUpperCase()}
              </Text>
            ),
          }}
        />
        <Stack.Screen name="bean/[roaster]/[bean]" options={{ title: BRAND }} />
        <Stack.Screen name="recipe/[id]" options={{ title: BRAND }} />
        <Stack.Screen name="roaster/[slug]" options={{ title: BRAND }} />
        <Stack.Screen
          name="review/[roaster]/[bean]"
          options={{
            title: BRAND,
            presentation: "modal",
            headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} />,
          }}
        />
        <Stack.Screen
          name="recipe/new"
          options={{
            title: BRAND,
            presentation: "modal",
            headerLeft: () => <HeaderIcon icon="close" label="Close" onPress={() => router.back()} />,
          }}
        />
      </Stack>
    </ApiProvider>
  );
}
