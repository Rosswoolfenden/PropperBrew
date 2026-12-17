import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { basketItems, checkouts, orderLines, orders, roasters, shopifyVariants, type Db } from "@propperbrew/db";
import { orderReference } from "@propperbrew/shared";
import { createShopifyOrder, findShopifyOrder } from "../shopify/orders";
import { requireStripe } from "./stripe";

/**
 * Give up on paying a roaster or creating their Shopify order after this many tries (then it needs
 * a person). Tries back off from a minute to an hour, so this covers about six hours of outage.
 */
export const MAX_ATTEMPTS = 12;
/** Minutes before the next try, after `attempts` failures: 1, 2, 4… up to an hour. */
const backoffMinutes = (attempts: number) => Math.min(2 ** Math.max(attempts - 1, 0), 60);
/** How long one try may take before someone else may pick the order up (Stripe and Shopify calls time out sooner). */
const CLAIM = sql`now() + interval '3 minutes'`;

/**
 * Stripe says the checkout is paid. Safe to call more than once (webhook retries, the order page
 * checking in): only the first call changes anything.
 */
export async function markCheckoutPaid(db: Db, checkoutId: string, payment: { paymentIntentId: string | null }) {
  const current = await db.query.checkouts.findFirst({ where: eq(checkouts.id, checkoutId), columns: { status: true } });
  // Expired too: a payment Stripe confirms late (its webhook retries for days) still counts.
  if (current?.status !== "open" && current?.status !== "expired") return;
  const chargeId = payment.paymentIntentId
    ? await requireStripe()
        .paymentIntents.retrieve(payment.paymentIntentId)
        .then((pi) => (typeof pi.latest_charge === "string" ? pi.latest_charge : (pi.latest_charge?.id ?? null)))
    : null;

  const paid = await db.transaction(async (tx) => {
    const [checkout] = await tx
      .update(checkouts)
      .set({ status: "paid", paidAt: new Date(), stripePaymentIntentId: payment.paymentIntentId, stripeChargeId: chargeId, updatedAt: new Date() })
      .where(and(eq(checkouts.id, checkoutId), inArray(checkouts.status, ["open", "expired"])))
      .returning();
    if (!checkout) return null;
    const paidOrders = await tx
      .update(orders)
      .set({ status: "paid", stripePaymentIntentId: payment.paymentIntentId, updatedAt: new Date() })
      .where(and(eq(orders.checkoutId, checkoutId), inArray(orders.status, ["pending_payment", "failed"])))
      .returning({ id: orders.id });
    // What they bought leaves their basket (anything they added since stays).
    const bought = await tx
      .select({ variantId: orderLines.shopifyVariantRowId })
      .from(orderLines)
      .where(inArray(orderLines.orderId, paidOrders.map((o) => o.id)));
    if (checkout.userId && bought.length > 0) {
      await tx.delete(basketItems).where(and(eq(basketItems.userId, checkout.userId), inArray(basketItems.shopifyVariantRowId, bought.map((b) => b.variantId))));
    }
    return checkout;
  });
  if (paid) await fulfilCheckout(db, checkoutId);
}

/** They never paid (Stripe expired the session): nothing will be sent. */
export async function markCheckoutExpired(db: Db, checkoutId: string) {
  await db.transaction(async (tx) => {
    const [checkout] = await tx
      .update(checkouts)
      .set({ status: "expired", updatedAt: new Date() })
      .where(and(eq(checkouts.id, checkoutId), eq(checkouts.status, "open")))
      .returning({ id: checkouts.id });
    if (checkout) await tx.update(orders).set({ status: "failed", updatedAt: new Date() }).where(eq(orders.checkoutId, checkoutId));
  });
}

/** Pay each roaster their share and create their Shopify order, for every paid order in the checkout. */
export async function fulfilCheckout(db: Db, checkoutId: string) {
  const pending = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.checkoutId, checkoutId), eq(orders.status, "paid")));
  for (const { id } of pending) await fulfilOrder(db, id);
}

async function fulfilOrder(db: Db, orderId: string) {
  // Claim it first: a slow try, an overlapping sweep or a second server can't send it twice.
  const [claimed] = await db
    .update(orders)
    .set({ claimedUntil: CLAIM })
    .where(and(eq(orders.id, orderId), eq(orders.status, "paid"), or(isNull(orders.claimedUntil), lt(orders.claimedUntil, sql`now()`))))
    .returning({ id: orders.id });
  if (!claimed) return;
  const [row] = await db
    .select({ order: orders, checkout: checkouts, roaster: { stripeAccountId: roasters.stripeAccountId } })
    .from(orders)
    .innerJoin(checkouts, eq(checkouts.id, orders.checkoutId))
    .innerJoin(roasters, eq(roasters.id, orders.roasterId))
    .where(eq(orders.id, orderId));
  if (!row) return;
  const { order, checkout, roaster } = row;
  const reference = orderReference(checkout.id);

  try {
    if (!order.stripeTransferId) {
      if (!roaster.stripeAccountId) throw new Error("The roaster has no Stripe account to pay");
      // Separate charges and transfers: the customer paid us once; each roaster gets their coffee
      // and delivery, less our commission. The idempotency key stops a retry paying twice.
      const transfer = await requireStripe().transfers.create(
        {
          amount: order.subtotalPence + order.shippingPence - order.platformFeePence,
          currency: "gbp",
          destination: roaster.stripeAccountId,
          transfer_group: checkout.id,
          ...(checkout.stripeChargeId && { source_transaction: checkout.stripeChargeId }),
          metadata: { orderId: order.id, reference },
        },
        { idempotencyKey: `transfer-${order.id}` },
      );
      await db.update(orders).set({ stripeTransferId: transfer.id, updatedAt: new Date() }).where(eq(orders.id, order.id));
    }

    const lines = await db
      .select({ shopifyVariantId: shopifyVariants.shopifyVariantId, quantity: orderLines.quantity, unitPricePence: orderLines.unitPricePence })
      .from(orderLines)
      .innerJoin(shopifyVariants, eq(shopifyVariants.id, orderLines.shopifyVariantRowId))
      .where(eq(orderLines.orderId, order.id));
    // Tried before: the order may have been created even though the reply never came.
    const existing = order.attempts > 0 ? await findShopifyOrder(order.roasterId, reference) : null;
    const shopifyOrder = existing ?? await createShopifyOrder({
      roasterId: order.roasterId,
      reference,
      email: checkout.email,
      address: checkout.shippingAddress,
      lines,
      shippingPence: order.shippingPence,
      totalPence: order.subtotalPence + order.shippingPence,
    });
    await db
      .update(orders)
      .set({ status: "pushed_to_shopify", shopifyOrderId: shopifyOrder.id, shopifyOrderName: shopifyOrder.name, lastError: null, claimedUntil: null, updatedAt: new Date() })
      .where(and(eq(orders.id, order.id), eq(orders.status, "paid")));
  } catch (err) {
    console.error(`Order ${order.id} (${reference}) not sent yet:`, err);
    await db
      .update(orders)
      .set({
        attempts: sql`${orders.attempts} + 1`,
        lastError: err instanceof Error ? err.message : String(err),
        nextAttemptAt: sql`now() + make_interval(mins => ${backoffMinutes(order.attempts + 1)})`,
        claimedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));
  }
}

/**
 * Every minute: retry paid orders that didn't reach the roaster (Stripe or Shopify was down), once
 * their back-off has passed, and close checkouts nobody paid for (Stripe sessions last 24 hours).
 */
export function startOrderSweeper(db: Db, intervalMs = 60_000) {
  let running = false;
  const run = async () => {
    // One sweep at a time: a slow one mustn't overlap the next.
    if (running) return;
    running = true;
    try {
      const stuck = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.status, "paid"),
            lt(orders.attempts, MAX_ATTEMPTS),
            // Its first try happens when it's paid; the sweep is for retries, and for first tries
            // that never finished (the server stopped mid-way).
            or(sql`${orders.attempts} > 0`, lt(orders.updatedAt, sql`now() - interval '2 minutes'`)),
            or(isNull(orders.nextAttemptAt), lte(orders.nextAttemptAt, sql`now()`)),
          ),
        );
      for (const { id } of stuck) await fulfilOrder(db, id);

      const stale = await db
        .select({ id: checkouts.id, stripeSessionId: checkouts.stripeSessionId })
        .from(checkouts)
        .where(and(eq(checkouts.status, "open"), lt(checkouts.createdAt, sql`now() - interval '25 hours'`)));
      for (const checkout of stale) {
        await closeStaleCheckout(db, checkout).catch((err) => console.error(`Couldn't close checkout ${checkout.id}:`, err));
      }
    } catch (err) {
      console.error("Order sweeper failed:", err);
    } finally {
      running = false;
    }
  };
  return setInterval(run, intervalMs);
}

/**
 * A checkout still open after Stripe's session would have ended. Ask Stripe rather than assume:
 * if the webhook never arrived (misconfigured, or the API was down), it may have been paid.
 */
async function closeStaleCheckout(db: Db, checkout: { id: string; stripeSessionId: string | null }) {
  if (!checkout.stripeSessionId) return markCheckoutExpired(db, checkout.id);
  const session = await requireStripe().checkout.sessions.retrieve(checkout.stripeSessionId);
  if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
    const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
    return markCheckoutPaid(db, checkout.id, { paymentIntentId });
  }
  if (session.status === "open") await requireStripe().checkout.sessions.expire(checkout.stripeSessionId);
  return markCheckoutExpired(db, checkout.id);
}
