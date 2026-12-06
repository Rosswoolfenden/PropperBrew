import { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { APPEARANCES, setAppearance, useAppearance, type Appearance } from "@/appearance";
import { fonts, themed, useColors } from "@/theme";
import { Body, GUTTER, Headline } from "@/ui";

const ICONS: Record<Appearance, ComponentProps<typeof MaterialIcons>["name"]> = {
  system: "brightness-auto",
  light: "light-mode",
  dark: "dark-mode",
};

/** App settings, opened from the menu on Profile. They're kept on this device. */
export default function SettingsScreen() {
  const styles = useStyles();
  const colors = useColors();
  const { appearance } = useAppearance();
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View role="region" aria-label="Appearance" style={styles.section}>
        <Headline>Appearance</Headline>
        <Body muted>Choose light or dark, or follow your phone&apos;s setting.</Body>
        <View role="radiogroup" aria-label="Appearance" style={styles.options}>
          {APPEARANCES.map(({ value, label }) => {
            const selected = appearance === value;
            return (
              <Pressable
                key={value}
                role="radio"
                aria-checked={selected}
                aria-label={label}
                onPress={() => setAppearance(value)}
                style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && { opacity: 0.7 }]}
              >
                <MaterialIcons name={ICONS[value]} size={22} color={colors.primary} />
                <Text style={styles.label}>{label}</Text>
                <MaterialIcons name={selected ? "radio-button-checked" : "radio-button-unchecked"} size={22} color={selected ? colors.primary : colors.outline} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    container: { padding: GUTTER, paddingBottom: 64, gap: 24 },
    section: { gap: 16, padding: 20, borderRadius: 12, backgroundColor: c.surfaceContainerLow },
    options: { gap: 8 },
    option: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, backgroundColor: c.surfaceContainerLowest },
    optionSelected: { backgroundColor: c.surfaceContainerHighest },
    label: { flex: 1, fontFamily: fonts.title, fontSize: 15, color: c.onSurface },
  }),
);
