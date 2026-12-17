/**
 * Money going back to the customer after they paid: a refund made in Stripe (in full or in part),
 * or a dispute the customer won. Each roaster's payout for the checkout is taken back in proportion
 * (the customer paid us once; each roaster was paid their share), so the platform doesn't carry it.
 *
 * Stripe reports refunds as a running total (`amount_refunded`), so each event takes back only
 * what's new since the last one. The reversals happen first, with idempotency keys, then the totals
 * here are moved on in one conditional update: a repeated event finds nothing new, and a failure
 * part-way is retried by Stripe without taking anything twice.
 */
import { and, eq, lt, ne, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { checkouts, orders, type Db } from "@propperbrew/db";
import { requireStripe } from "./stripe";

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

/** Stripe refunded some or all of a charge (from its dashboard, or our own refund of a delivery that couldn't be sent). */
export async function recordRefund(db: Db, charge: Stripe.Charge) {
  const checkout = await db.query.checkouts.findFirst({ where: eq(checkouts.stripeChargeId, charge.id) });
  if (!checkout || charge.amount_refunded <= checkout.refundedPence) return;
  await takeBack(db, checkout, charge.amount_refunded, charge.amount_refunded >= charge.amount);
}

/** A dispute opened, or was decided. Lost: the customer has their money back, as with a full refund. */
export async function recordDispute(db: Db, dispute: Stripe.Dispute, closed: boolean) {
  const chargeId = idOf(dispute.charge);
  if (!chargeId) return;
  const checkout = await db.query.checkouts.findFirst({ where: eq(checkouts.stripeChargeId, chargeId) });
  if (!checkout) return;
  if (!closed) {
    await db.update(checkouts).set({ disputeStatus: "open", updatedAt: new Date() }).where(eq(checkouts.id, checkout.id));
    return;
  }
  if (dispute.status === "lost") {
    if (checkout.disputeStatus !== "lost") await takeBack(db, checkout, checkout.totalPence, true);
    await db.update(checkouts).set({ disputeStatus: "lost", updatedAt: new Date() }).where(eq(checkouts.id, checkout.id));
  } else if (dispute.status === "won") {
    await db.update(checkouts).set({ disputeStatus: "won", updatedAt: new Date() }).where(eq(checkouts.id, checkout.id));
  }
}

/**
 * The customer has had `refundedTotal` back in all: take back each roaster's share of what's new,
 * and (if it's everything) mark their orders refunded, so nothing more is sent or counted.
 */
async function takeBack(db: Db, checkout: typeof checkouts.$inferSelect, refundedTotal: number, full: boolean) {
  const newly = Math.min(refundedTotal, checkout.totalPence) - checkout.refundedPence;
  if (newly <= 0 && !full) return;
  const rows = await db.select().from(orders).where(eq(orders.checkoutId, checkout.id));

  const reversals: { orderId: string; amount: number }[] = [];
  for (const order of rows) {
    const paidOut = order.subtotalPence + order.shippingPence - order.platformFeePence;
    const left = paidOut - order.reversedPence;
    if (!order.stripeTransferId || left <= 0) continue;
    // Their share of what's been refunded, or all that's left of it when it's everything.
    const amount = full ? left : Math.min(left, Math.round((newly * paidOut) / checkout.totalPence));
    if (amount <= 0) continue;
    await requireStripe().transfers.createReversal(
      order.stripeTransferId,
      { amount, metadata: { orderId: order.id, refundedTotal: String(refundedTotal) } },
      { idempotencyKey: `reversal-${order.id}-${refundedTotal}` },
    );
    reversals.push({ orderId: order.id, amount });
  }

  await db.transaction(async (tx) => {
    const [moved] = await tx
      .update(checkouts)
      .set({ refundedPence: Math.min(refundedTotal, checkout.totalPence), updatedAt: new Date() })
      .where(and(eq(checkouts.id, checkout.id), lt(checkouts.refundedPence, Math.min(refundedTotal, checkout.totalPence) + (full ? 1 : 0))))
      .returning({ id: checkouts.id });
    if (!moved) return;
    for (const { orderId, amount } of reversals) {
      await tx.update(orders).set({ reversedPence: sql`${orders.reversedPence} + ${amount}`, updatedAt: new Date() }).where(eq(orders.id, orderId));
    }
    if (full) {
      await tx.update(orders).set({ status: "refunded", updatedAt: new Date() }).where(and(eq(orders.checkoutId, checkout.id), ne(orders.status, "refunded")));
    }
  });
}
