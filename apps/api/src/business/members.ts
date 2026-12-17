import { and, eq } from "drizzle-orm";
import { profiles, roasterMembers, type Db } from "@propperbrew/db";
import type { RoasterRole } from "@propperbrew/shared";

/**
 * Adds a person to a roaster's team, after Shopify has confirmed they run its store: as owner if
 * the roaster has none yet and they may own it, otherwise as staff. Their account becomes a
 * business account. `canOwn` is false for Shopify staff who aren't the store's account owner, so
 * whoever signs in first doesn't take charge of payouts.
 */
export function joinRoaster(db: Db, roasterId: string, userId: string, { canOwn = true } = {}): Promise<RoasterRole> {
  return db.transaction(async (tx) => {
    const existing = await tx.query.roasterMembers.findFirst({
      where: and(eq(roasterMembers.roasterId, roasterId), eq(roasterMembers.userId, userId)),
    });
    await tx.update(profiles).set({ accountType: "business" }).where(eq(profiles.id, userId));
    if (existing) return existing.role;

    // As owner if there's none (one owner per roaster is enforced by a unique index, so if
    // someone else became owner at the same moment, this inserts nothing), otherwise as staff.
    if (canOwn) {
      const [owner] = await tx.insert(roasterMembers).values({ roasterId, userId, role: "owner" }).onConflictDoNothing().returning();
      if (owner) return "owner";
    }
    await tx.insert(roasterMembers).values({ roasterId, userId, role: "staff" }).onConflictDoNothing();
    return "staff";
  });
}
