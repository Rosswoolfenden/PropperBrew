import { translateGrind, type ResolvedGrind } from "@propperbrew/shared";
import { useMyGrinder } from "./my-grinder";

/**
 * A recipe's grind on your grinder, when the recipe's is one we know and yours is a different one:
 * "On your Baratza Encore" / "about 13".
 */
export function useGrindOnMine(grind: ResolvedGrind | null) {
  const { grinder: mine } = useMyGrinder();
  if (!grind || !mine || mine.id === grind.grinderId) return null;
  const { setting, outOfRange } = translateGrind(grind.microns, mine);
  const limit = outOfRange === "finer" ? " (as fine as it goes)" : outOfRange === "coarser" ? " (as coarse as it goes)" : "";
  return { label: `On your ${mine.name}`, value: `about ${setting}${limit}` };
}
