/**
 * Whether a subscription's coffee can still be sent, and what to do when it can't: a coffee
 * that's sold out skips (and refunds) that delivery; one that's been withdrawn, or a roaster that
 * isn't selling through PropperBrew any more, pauses the subscription so nobody's charged for
 * coffee that won't come.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { coffeeBeans, roasters, shopifyVariants, subscriptions, type Db } from "@propperbrew/db";
import { notifyOne } from "../lib/notify";
import { requireStripe } from "./stripe";

export type DeliveryProblem = { action: "pause" | "skip"; reason: string };

/** Why this subscription's coffee can't be delivered right now, or null if it can. */
export async function deliveryProblem(db: Db, subscriptionId: string): Promise<DeliveryProblem | null> {
  const [row] = await db
    .select({
      inStock: shopifyVariants.inStock,
      alwaysAvailable: shopifyVariants.alwaysAvailable,
      bean: coffeeBeans.name,
      archived: coffeeBeans.isArchived,
      roaster: roasters.name,
      roasterActive: roasters.isActive,
      uninstalled: sql<boolean>`${roasters.shopifyUninstalledAt} is not null`,
      payable: sql<boolean>`${roasters.stripeAccountId} is not null and ${roasters.stripePayoutsEnabled}`,
    })
    .from(subscriptions)
    .innerJoin(shopifyVariants, eq(shopifyVariants.id, subscriptions.shopifyVariantRowId))
    .innerJoin(coffeeBeans, eq(coffeeBeans.id, shopifyVariants.coffeeBeanId))
    .innerJoin(roasters, eq(roasters.id, subscriptions.roasterId))
    .where(eq(subscriptions.id, subscriptionId));
  if (!row) return null;
  if (!row.roasterActive || row.uninstalled || !row.payable) {
    return { action: "pause", reason: `${row.roaster} isn't taking orders through PropperBrew right now.` };
  }
  if (row.archived) return { action: "pause", reason: `${row.bean} isn't available any more.` };
  if (!row.inStock && !row.alwaysAvailable) return { action: "skip", reason: `${row.bean} is sold out.` };
  return null;
}

/** Pause it in Stripe (nothing's billed while paused) and here, and tell the subscriber why. */
export async function pauseUndeliverable(db: Db, subscriptionId: string, reason: string) {
  const [sub] = await db
    .select({ id: subscriptions.id, userId: subscriptions.userId, title: subscriptions.title, stripeSubscriptionId: subscriptions.stripeSubscriptionId })
    .from(subscriptions)
    .where(and(eq(subscriptions.id, subscriptionId), eq(subscriptions.status, "active")));
  if (!sub?.stripeSubscriptionId) return;
  await requireStripe().subscriptions.update(sub.stripeSubscriptionId, { pause_collection: { behavior: "void" } });
  await db.update(subscriptions).set({ status: "paused", pausedReason: reason, updatedAt: new Date() }).where(eq(subscriptions.id, sub.id));
  if (sub.userId) {
    await notifyOne(db, sub.userId, {
      kind: "subscription",
      title: "Your subscription is paused",
      body: `${reason} We've paused your ${sub.title} subscription, so you won't be charged. Resume it when it's back.`,
      path: "/subscriptions",
    });
  }
}

/**
 * Something changed that may stop subscriptions being delivered (a coffee withdrawn, a roaster
 * disconnecting Shopify or turning off payouts): pause the ones that now can't be, before anyone's
 * charged. A failure here is only logged: each delivery checks again before it's sent.
 */
export async function pauseUndeliverableSubscriptions(db: Db, where: { roasterId: string } | { beanIds: string[] }) {
  if ("beanIds" in where && where.beanIds.length === 0) return;
  const affected = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .innerJoin(shopifyVariants, eq(shopifyVariants.id, subscriptions.shopifyVariantRowId))
    .where(
      and(
        eq(subscriptions.status, "active"),
        "roasterId" in where ? eq(subscriptions.roasterId, where.roasterId) : inArray(shopifyVariants.coffeeBeanId, where.beanIds),
      ),
    );
  for (const { id } of affected) {
    try {
      const problem = await deliveryProblem(db, id);
      if (problem?.action === "pause") await pauseUndeliverable(db, id, problem.reason);
    } catch (err) {
      console.error(`Couldn't pause subscription ${id}:`, err);
    }
  }
}
