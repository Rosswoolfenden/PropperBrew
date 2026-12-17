/**
 * Grind settings across grinders. Every grinder's setting is put into an approximate particle size
 * in microns, so a recipe dialled in on one grinder can be given as a starting point on another.
 *
 * Sizes come from reference points on one scale for every grinder (see grinder-data.ts), not from
 * makers' "microns per click": on conical burrs that's how far the burr moves, which changes the
 * grounds by much less. The result is approximate: burr shapes differ, so the same size won't taste
 * the same on two grinders, and each grinder's zero varies a little. Show translations as "about".
 */
import { GRINDER_DATA } from "./grinder-data";

/** How a grinder's setting is written. */
export type GrindScale =
  /** Clicks counted from zero (burrs touching): "24 clicks". */
  | { kind: "clicks" }
  /** A numbered dial, marked down to `step` (1, 0.5, 0.1…): "14", "2.5". */
  | { kind: "dial"; step: number }
  /**
   * Numbers with `subSteps` marks after each, written number.mark: "2.2" on a Fellow Ode is two
   * marks past 2. Settings are stored as marks from 0.
   */
  | { kind: "marks"; subSteps: number }
  /** rotation.clicks, e.g. "1.22" (Kingrinder): 22 clicks into the second turn. Stored as total clicks. */
  | { kind: "turns"; clicksPerRotation: number }
  /** 1Zpresso-style rotation.number.click, e.g. "1.5.2". Settings are stored as total clicks. */
  | { kind: "rotation"; numbersPerRotation: number; clicksPerNumber: number };

export type Grinder = {
  id: string;
  name: string;
  /** Other ways people write it, lowercased, for matching free text. */
  aliases: string[];
  scale: GrindScale;
  /** Usable range, in the scale's units (total clicks or marks where those are stored). */
  min: number;
  max: number;
  /**
   * [setting, microns] pairs, finest first; sizes between and beyond them follow the straight lines
   * through them.
   */
  points: readonly (readonly [number, number])[];
  /** Where the points come from. */
  source: { name: string; url: string };
};

export const GRINDERS: readonly Grinder[] = GRINDER_DATA;

const byId = new Map(GRINDERS.map((g) => [g.id, g]));
export const grinderById = (id: string | null | undefined) => (id ? byId.get(id) : undefined);

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The grinder someone means by "Comandante C40", "comandante", "Encore"… or undefined. */
export function findGrinder(text: string | null | undefined): Grinder | undefined {
  const wanted = squash(text ?? "");
  if (!wanted) return undefined;
  const names = (g: Grinder) => [g.name, ...g.aliases].map(squash);
  // Exactly, or at the end ("my Baratza Encore"), but not "Baratza Encore ESP", a different grinder.
  return GRINDERS.find((g) => names(g).includes(wanted)) ?? GRINDERS.find((g) => names(g).some((n) => n.length >= 4 && wanted.endsWith(n)));
}

/** The smallest change the grinder's setting can make, in its units. */
export const stepOf = (g: Grinder) => (g.scale.kind === "dial" ? g.scale.step : 1);

/** "24 clicks", "22", "1.5.2", "2.2"… as written on that grinder → its setting, or null if it isn't one. */
export function parseSetting(g: Grinder, text: string | null | undefined): number | null {
  const t = (text ?? "").trim().replace(",", ".");
  let value: number | null = null;
  // Clicks counted out, on grinders that click: "75 clicks".
  const clicks = /^(\d+)\s*clicks?$/i.exec(t);
  if (clicks && (g.scale.kind === "rotation" || g.scale.kind === "turns" || g.scale.kind === "clicks")) {
    value = Number(clicks[1]);
  } else if (g.scale.kind === "rotation") {
    const { numbersPerRotation, clicksPerNumber } = g.scale;
    const parts = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(t);
    if (parts) {
      const [r, n, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3] ?? 0)];
      if (n < numbersPerRotation && c < clicksPerNumber) value = (r * numbersPerRotation + n) * clicksPerNumber + c;
    }
  } else if (g.scale.kind === "turns") {
    const parts = /^(\d+)\.(\d{1,2})$/.exec(t);
    if (parts && Number(parts[2]) < g.scale.clicksPerRotation) value = Number(parts[1]) * g.scale.clicksPerRotation + Number(parts[2]);
  } else if (g.scale.kind === "marks") {
    const parts = /^(\d+)(?:\.(\d))?$/.exec(t);
    if (parts && Number(parts[2] ?? 0) < g.scale.subSteps) value = Number(parts[1]) * g.scale.subSteps + Number(parts[2] ?? 0);
  } else {
    // The whole setting must be a number: "2 turns" or "24-26" isn't one, so it stays as written.
    const number = /^(\d+(?:\.\d+)?)$/.exec(t);
    if (number) value = Number(number[1]);
  }
  if (value === null || value < g.min || value > g.max) return null;
  const step = stepOf(g);
  return Math.abs(value / step - Math.round(value / step)) < 1e-6 ? value : null;
}

/** A setting as the grinder writes it: "24 clicks", "14", "1.5.2". */
export function formatSetting(g: Grinder, value: number): string {
  if (g.scale.kind === "clicks") return `${value} ${value === 1 ? "click" : "clicks"}`;
  if (g.scale.kind === "dial") return String(Number(value.toFixed(2)));
  if (g.scale.kind === "turns") {
    const { clicksPerRotation } = g.scale;
    return `${Math.floor(value / clicksPerRotation)}.${String(value % clicksPerRotation).padStart(2, "0")}`;
  }
  if (g.scale.kind === "marks") {
    const mark = value % g.scale.subSteps;
    return mark === 0 ? String(value / g.scale.subSteps) : `${Math.floor(value / g.scale.subSteps)}.${mark}`;
  }
  const { numbersPerRotation, clicksPerNumber } = g.scale;
  const numbers = Math.floor(value / clicksPerNumber);
  return `${Math.floor(numbers / numbersPerRotation)}.${numbers % numbersPerRotation}.${value % clicksPerNumber}`;
}

/** The stretch of the grinder's reference line that `x` falls in (by setting, or by size). */
function segment(g: Grinder, x: number, by: 0 | 1) {
  const { points } = g;
  let i = 0;
  while (i < points.length - 2 && x > points[i + 1]![by]) i++;
  return [points[i]!, points[i + 1]!] as const;
}

/** The approximate particle size at a setting, in microns. */
export function toMicrons(g: Grinder, value: number): number {
  const [[s0, m0], [s1, m1]] = segment(g, value, 0);
  return Math.round(m0 + ((value - s0) * (m1 - m0)) / (s1 - s0));
}

/**
 * The setting nearest a size in microns. `outOfRange` says the grinder can't go that fine or coarse,
 * in which case `value` is as far as it goes.
 */
export function fromMicrons(g: Grinder, microns: number): { value: number; outOfRange: "finer" | "coarser" | null } {
  const step = stepOf(g);
  const [[s0, m0], [s1, m1]] = segment(g, microns, 1);
  const exact = s0 + ((microns - m0) * (s1 - s0)) / (m1 - m0);
  const value = Number((Math.round(exact / step) * step).toFixed(2));
  if (value < g.min) return { value: g.min, outOfRange: "finer" };
  if (value > g.max) return { value: g.max, outOfRange: "coarser" };
  return { value, outOfRange: null };
}

/** Words for a size in microns, on Honest Coffee Guide's grind size chart (the scale the points use). */
export const GRIND_BANDS = [
  { upTo: 200, label: "Extra fine" },
  { upTo: 400, label: "Fine" },
  { upTo: 600, label: "Medium-fine" },
  { upTo: 800, label: "Medium" },
  { upTo: 1000, label: "Medium-coarse" },
  { upTo: 1200, label: "Coarse" },
  { upTo: Infinity, label: "Extra coarse" },
] as const;
export const grindBand = (microns: number) => GRIND_BANDS.find((b) => microns <= b.upTo)!.label;

/** A recipe's grind as we understand it: which grinder, what setting, and roughly how fine. */
export type ResolvedGrind = { grinderId: string; value: number; microns: number; band: string };

/** Make sense of a recipe's grinder and setting as written, when they're a grinder we know. */
export function resolveGrind(grinderText: string | null | undefined, settingText: string | null | undefined) {
  const grinder = findGrinder(grinderText);
  if (!grinder) return null;
  const value = parseSetting(grinder, settingText);
  if (value === null) return null;
  return { grinder, value };
}

/** The same grind on another grinder: "about 13", with a note if it can't go that far. */
export function translateGrind(microns: number, to: Grinder) {
  const { value, outOfRange } = fromMicrons(to, microns);
  return { value, setting: formatSetting(to, value), outOfRange };
}
