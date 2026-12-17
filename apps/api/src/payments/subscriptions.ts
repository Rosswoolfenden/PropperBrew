import { and, eq, inArray } from "drizzle-orm";
import type Stripe from "stripe";
import { checkouts, orderLines, orders, roasters, subscriptions, type Db } from "@propperbrew/db";
import { platformFee } from "@propperbrew/shared";
import { notifyOne } from "../lib/notify";
import { deliveryProblem, pauseUndeliverable } from "./deliverable";
import { fulfilCheckout } from "./fulfil";
import { requireStripe } from "./stripe";

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

/** Stripe moved these between API versions; read whichever is there. */
function invoiceSubscriptionId(invoice: Stripe.Invoice) {
  const legacy = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription;
  return idOf(legacy) ?? idOf(invoice.parent?.subscription_details?.subscription);
}
function periodEnd(sub: Stripe.Subscription) {
  const end = sub.items?.data?.[0]?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  return end ? new Date(end * 1000) : null;
}
const statusOf = (sub: Stripe.Subscription) =>
  sub.status === "canceled" || sub.status === "incomplete_expired" ? "cancelled" : sub.pause_collection ? "paused" : "active";

/**
 * Ours for this invoice. Usually found by Stripe's subscription id, which checkout.session.completed
 * links up; but Stripe doesn't promise to send that before the first invoice.paid, so it's also
 * found (and linked) by the id we put in the subscription's metadata. Not ours at all: null.
 */
async function subscriptionForInvoice(db: Db, invoice: Stripe.Invoice, stripeSubscriptionId: string) {
  const find = (where: ReturnType<typeof eq>) =>
    db
      .select({ sub: subscriptions, commissionBps: roasters.commissionBps })
      .from(subscriptions)
      .innerJoin(roasters, eq(roasters.id, subscriptions.roasterId))
      .where(where)
      .then(([row]) => row);
  const linked = await find(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId));
  if (linked) return linked;
  const ours = invoice.parent?.subscription_details?.metadata?.subscriptionId;
  if (!ours) return null;
  await db
    .update(subscriptions)
    .set({ stripeSubscriptionId, stripeCustomerId: idOf(invoice.customer), status: "active", updatedAt: new Date() })
    .where(and(eq(subscriptions.id, ours), eq(subscriptions.status, "pending")));
  const row = await find(eq(subscriptions.id, ours));
  return row?.sub.stripeSubscriptionId === stripeSubscriptionId ? row : null;
}

/**
 * The charge that paid an invoice, which the roaster's payout is drawn from (source_transaction),
 * so it doesn't wait on the platform's own balance. Stripe no longer puts it on the invoice; it's
 * on the invoice's payment. Without one the payout would fail, so this throws and Stripe retries.
 */
async function chargeOf(invoice: Stripe.Invoice): Promise<string> {
  const legacy = idOf((invoice as unknown as { charge?: string | { id: string } | null }).charge);
  if (legacy) return legacy;
  const payments = await requireStripe().invoicePayments.list({ invoice: invoice.id!, status: "paid", expand: ["data.payment.payment_intent"] });
  for (const { payment } of payments.data) {
    const charge = idOf(payment.charge) ?? (typeof payment.payment_intent === "object" ? idOf(payment.payment_intent?.latest_charge) : null);
    if (charge) return charge;
  }
  throw new Error(`No charge found for paid invoice ${invoice.id}`);
}

/** Checkout finished: the subscription exists in Stripe now. */
export async function activateSubscription(db: Db, subscriptionId: string, session: Stripe.Checkout.Session) {
  const stripeSubscriptionId = idOf(session.subscription);
  if (!stripeSubscriptionId) return;
  const sub = await requireStripe().subscriptions.retrieve(stripeSubscriptionId);
  await db
    .update(subscriptions)
    .set({ stripeSubscriptionId, stripeCustomerId: idOf(session.customer), status: statusOf(sub), nextDeliveryAt: periodEnd(sub), updatedAt: new Date() })
    // Active already if its first invoice arrived first (deliverInvoice linked it up then).
    .where(and(eq(subscriptions.id, subscriptionId), inArray(subscriptions.status, ["pending", "active"])));
}

/** Stripe's view of a subscription changed (paused, resumed, cancelled, renewed). */
export async function syncSubscription(db: Db, sub: Stripe.Subscription) {
  const status = statusOf(sub);
  await db
    .update(subscriptions)
    // Running again: whatever paused it is over.
    .set({ status, nextDeliveryAt: periodEnd(sub), ...(status !== "paused" && { pausedReason: null }), updatedAt: new Date() })
    .where(eq(subscriptions.stripeSubscriptionId, sub.id));
}

/**
 * An invoice was paid: that's one delivery. It becomes a paid checkout with one order, which goes
 * the usual way (payout to the roaster, order into their Shopify). Each invoice only once.
 */
export async function deliverInvoice(db: Db, invoice: Stripe.Invoice) {
  const stripeSubscriptionId = invoiceSubscriptionId(invoice);
  if (!stripeSubscriptionId || !invoice.id) return;
  const row = await subscriptionForInvoice(db, invoice, stripeSubscriptionId);
  if (!row) return;
  const { sub } = row;
  const subtotal = sub.unitPricePence * sub.quantity;
  const chargeId = await chargeOf(invoice);

  // Can it still be sent? If not, the money goes straight back, before anything's recorded (the
  // idempotency key makes a retried webhook refund once), and the delivery shows as refunded.
  const problem = await deliveryProblem(db, sub.id);
  if (problem) {
    await requireStripe().refunds.create({ charge: chargeId, metadata: { invoice: invoice.id, reason: problem.reason } }, { idempotencyKey: `refund-${invoice.id}` });
  }

  const checkoutId = await db.transaction(async (tx) => {
    const [checkout] = await tx
      .insert(checkouts)
      .values({
        userId: sub.userId,
        status: "paid",
        totalPence: subtotal + sub.shippingPence,
        email: sub.email,
        shippingAddress: sub.shippingAddress,
        subscriptionId: sub.id,
        stripeInvoiceId: invoice.id,
        stripeChargeId: chargeId,
        paidAt: new Date(),
        // Refunded already (it couldn't be sent): Stripe's charge.refunded then has nothing new.
        refundedPence: problem ? subtotal + sub.shippingPence : 0,
      })
      .onConflictDoNothing({ target: checkouts.stripeInvoiceId })
      .returning({ id: checkouts.id });
    if (!checkout) return null;
    const [order] = await tx
      .insert(orders)
      .values({
        checkoutId: checkout.id,
        userId: sub.userId,
        roasterId: sub.roasterId,
        status: problem ? "refunded" : "paid",
        subtotalPence: subtotal,
        shippingPence: sub.shippingPence,
        platformFeePence: platformFee(subtotal, row.commissionBps),
        shippingAddress: sub.shippingAddress,
      })
      .returning({ id: orders.id });
    await tx.insert(orderLines).values({ orderId: order!.id, shopifyVariantRowId: sub.shopifyVariantRowId, quantity: sub.quantity, unitPricePence: sub.unitPricePence, title: sub.title });
    return checkout.id;
  });
  if (!checkoutId) return;
  if (!problem) return fulfilCheckout(db, checkoutId);
  if (problem.action === "pause") return pauseUndeliverable(db, sub.id, problem.reason);
  if (sub.userId) {
    await notifyOne(db, sub.userId, {
      kind: "subscription",
      title: "This delivery was skipped",
      body: `${problem.reason} Your ${sub.title} delivery was skipped and refunded; the next one comes as usual.`,
      path: "/orders",
    });
  }
}
