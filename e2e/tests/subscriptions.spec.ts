/** Coffee subscriptions on the website: subscribing, each delivery becoming an order, and managing it. */
import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { accessToken, accounts, apiEnv, apiUrl, createUser, deleteTestUsers, ports, seed, sql } from "../fixtures";

const fakeStripe = `http://localhost:${ports.fakeStripe}`;
const main = (page: Page) => page.getByRole("main");
const kochereSubscribe = `/${seed.kochere.roasterSlug}/${seed.kochere.slug}/subscribe`;
const owner = "00000000-0000-4000-8000-00000000000c";

async function signIn(page: Page, account: { email: string; password: string }, from = "/sign-in") {
  await page.goto(from);
  const form = page.locator("form").filter({ has: page.getByLabel("Password", { exact: true }) });
  await form.getByLabel("Email address", { exact: true }).fill(account.email);
  await form.getByLabel("Password", { exact: true }).fill(account.password);
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
}

const renew = (request: APIRequestContext, subscriptionId: string) =>
  request.post(`${fakeStripe}/__subscriptions/${sql(`select stripe_subscription_id from subscriptions where id = '${subscriptionId}'`)}/renew`);
const deliveries = (subscriptionId: string) => Number(sql(`select count(*) from checkouts where subscription_id = '${subscriptionId}'`));

const cleanUp = () =>
  sql(`delete from checkouts where subscription_id is not null; delete from subscriptions;
       delete from roaster_members where roaster_id = '${seed.payingRoaster.id}' and user_id = '${owner}';`);
test.beforeEach(cleanUp);
test.afterAll(() => {
  cleanUp();
  deleteTestUsers();
});

test("subscribe to a coffee; each delivery is an order; pause, resume and cancel", async ({ page, request }) => {
  await signIn(page, accounts.alice);
  await expect(page).toHaveURL("/");
  await page.goto(`/${seed.kochere.roasterSlug}/${seed.kochere.slug}`);
  await main(page).getByRole("link", { name: "Or subscribe: a bag every 2 or 4 weeks" }).click();
  await expect(page).toHaveURL(kochereSubscribe);

  const form = main(page).getByRole("form", { name: "Subscribe" });
  await form.getByLabel("Bags each time").selectOption("2");
  await form.locator("label").filter({ hasText: "Every 4 weeks" }).click();
  const summary = form.getByRole("complementary", { name: "Your subscription" });
  await expect(summary.locator(".summary-lines")).toHaveText(/2 × 250g \/ Wholebean£28\.00Delivery£3\.95Every 4 weeks£31\.95/);
  await form.getByRole("button", { name: "Subscribe · £31.95" }).click();
  await expect(form.getByText("Enter a UK postcode, like LS1 6DT")).toBeVisible();
  await form.getByLabel("Full name").fill("Alice Smith");
  await form.getByLabel("Street address").fill("1 Mare Street");
  await form.getByLabel("Town or city").fill("London");
  await form.getByLabel("Postcode").fill("e8 1aa");
  await form.getByRole("button", { name: "Subscribe · £31.95" }).click();

  // Stripe's page for the first payment.
  await expect(page).toHaveURL(new RegExp(`^${fakeStripe}/pay/`));
  await expect(page.getByLabel("Order summary")).toContainText("Delivery from Hackney Heights");
  await page.getByRole("button", { name: "Pay £31.95" }).click();

  await expect(page).toHaveURL(/\/subscriptions\?started=[0-9a-f-]{36}$/);
  const subscriptionId = page.url().split("started=")[1]!;
  await expect(main(page).getByRole("status")).toHaveText("You're subscribed. Your first bag is on its way.");
  const card = main(page).getByRole("listitem", { name: "Kochere Natural · 250g / Wholebean" });
  await expect(card).toContainText("Active");
  await expect(card).toContainText("2 × 250g / Wholebean from Hackney Heights · every 4 weeks · £31.95 each time");
  await expect(card).toContainText(/Next one is paid for and sent on \w+day \d+ \w+\./);

  // The first payment is the first delivery: an order the roaster is paid for, in their Shopify.
  expect(sql(`select o.status || '|' || o.subtotal_pence || '|' || o.shipping_pence from orders o join checkouts c on c.id = o.checkout_id where c.subscription_id = '${subscriptionId}'`)).toBe(
    "pushed_to_shopify|2800|395",
  );

  // Every period after, another one.
  await renew(request, subscriptionId);
  await expect.poll(() => deliveries(subscriptionId)).toBe(2);

  // Paused: nothing is billed or sent.
  await card.getByRole("button", { name: "Pause" }).click();
  await expect(card).toContainText("Paused: nothing is sent or charged until you resume.");
  await renew(request, subscriptionId);
  await page.waitForTimeout(500);
  expect(deliveries(subscriptionId)).toBe(2);

  await card.getByRole("button", { name: "Resume" }).click();
  await expect(card).toContainText("Active");

  await card.getByRole("button", { name: "Cancel subscription" }).click();
  await card.getByRole("button", { name: "Keep it" }).click();
  await expect(card).toContainText("Active");
  await card.getByRole("button", { name: "Cancel subscription" }).click();
  await card.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(card).toContainText("Cancelled");
  await expect(card.getByRole("button")).toHaveCount(0);
  const stripeSub = ((await (await request.get(`${fakeStripe}/__state`)).json()).subscriptions as { metadata: { subscriptionId: string }; status: string }[]).find(
    (s) => s.metadata.subscriptionId === subscriptionId,
  );
  expect(stripeSub?.status).toBe("canceled");
});

test.describe("when the coffee can't be sent", () => {
  const card = (page: Page) => main(page).getByRole("listitem", { name: "Kochere Natural · 250g / Wholebean" });
  const stripeState = async (request: APIRequestContext) => (await request.get(`${fakeStripe}/__state`)).json();
  const subStatus = (id: string) => sql(`select status || '|' || coalesce(paused_reason, '') from subscriptions where id = '${id}'`);
  const lastOrder = (id: string) =>
    sql(`select o.status from orders o join checkouts c on c.id = o.checkout_id where c.subscription_id = '${id}' order by c.created_at desc limit 1`);
  const notices = () => sql(`select string_agg(title, ' / ' order by created_at) from notifications where user_id = '${seed.alice.id}' and kind = 'subscription'`);

  /** Alice subscribes to Kochere (2 bags every 4 weeks); the first delivery goes out. */
  async function subscribe(page: Page) {
    await signIn(page, accounts.alice);
    await expect(page).toHaveURL("/");
    await page.goto(kochereSubscribe);
    const form = main(page).getByRole("form", { name: "Subscribe" });
    await form.getByLabel("Full name").fill("Alice Smith");
    await form.getByLabel("Street address").fill("1 Mare Street");
    await form.getByLabel("Town or city").fill("London");
    await form.getByLabel("Postcode").fill("e8 1aa");
    await form.getByRole("button", { name: /^Subscribe · / }).click();
    await page.getByRole("button", { name: /^Pay / }).click();
    await expect(page).toHaveURL(/\/subscriptions\?started=[0-9a-f-]{36}$/);
    const id = page.url().split("started=")[1]!;
    await expect.poll(() => lastOrder(id)).toBe("pushed_to_shopify");
    return id;
  }

  /** A product webhook from (fake) Shopify, signed like the real thing. */
  async function productWebhook(request: APIRequestContext, topic: string, product: object) {
    const body = JSON.stringify(product);
    const res = await request.post(`${apiUrl}/webhooks/shopify/products`, {
      headers: {
        "content-type": "application/json",
        "x-shopify-hmac-sha256": createHmac("sha256", apiEnv.SHOPIFY_API_SECRET).update(body, "utf8").digest("base64"),
        "x-shopify-topic": topic,
        "x-shopify-shop-domain": "hackney-heights.myshopify.com",
        "x-shopify-event-id": `evt-${Date.now()}-${Math.random()}`,
      },
      data: body,
    });
    expect(res.status()).toBe(200);
  }

  test.beforeEach(() => sql(`delete from notifications where user_id = '${seed.alice.id}'`));
  // Kochere back on sale, as seeded.
  test.afterEach(() =>
    sql(`update coffee_beans set is_archived = false where id = '${seed.kochere.id}';
         update shopify_products set deleted_at = null where shopify_product_id = '1101';
         update shopify_variants set in_stock = true where shopify_variant_id = '3001';
         delete from notifications where user_id = '${seed.alice.id}';`),
  );

  test("withdrawn on Shopify: the subscription is paused before anyone's charged, and can't be resumed", async ({ page, request }) => {
    const id = await subscribe(page);
    await productWebhook(request, "products/delete", { id: 1101 });
    await expect.poll(() => subStatus(id)).toBe("paused|Kochere Natural isn't available any more.");
    expect(notices()).toBe("Your subscription is paused");

    await page.goto("/subscriptions");
    await expect(card(page)).toContainText("Paused: Kochere Natural isn't available any more. Nothing is sent or charged until it's back.");
    await card(page).getByRole("button", { name: "Resume" }).click();
    await expect(main(page).getByRole("alert")).toHaveText("Kochere Natural isn't available any more. You can resume once it's back.");
    expect(subStatus(id)).toBe("paused|Kochere Natural isn't available any more.");

    // Paused in Stripe too: the next period bills nothing.
    await renew(request, id);
    await page.waitForTimeout(500);
    expect(deliveries(id)).toBe(1);
  });

  test("withdrawn without us hearing: that payment is refunded (once) and the subscription paused", async ({ page, request }) => {
    const id = await subscribe(page);
    sql(`update coffee_beans set is_archived = true where id = '${seed.kochere.id}'`);
    await renew(request, id);
    await expect.poll(() => lastOrder(id)).toBe("refunded");
    await expect.poll(() => subStatus(id)).toBe("paused|Kochere Natural isn't available any more.");

    const state = await stripeState(request);
    const invoice = state.invoices.at(-1) as { id: string };
    expect((state.refunds as { metadata: { invoice: string } }[]).filter((r) => r.metadata.invoice === invoice.id)).toHaveLength(1);
    // Stripe sending it again changes nothing: no second refund, no second order.
    await request.post(`${fakeStripe}/__invoices/${invoice.id}/resend`);
    expect(((await stripeState(request)).refunds as { metadata: { invoice: string } }[]).filter((r) => r.metadata.invoice === invoice.id)).toHaveLength(1);
    expect(deliveries(id)).toBe(2);
    expect(notices()).toBe("Your subscription is paused");

    // The refunded delivery says so.
    const checkoutId = sql(`select id from checkouts where subscription_id = '${id}' order by created_at desc limit 1`);
    await page.goto(`/orders/${checkoutId}`);
    await expect(main(page).getByRole("heading", { level: 1, name: "This delivery was refunded." })).toBeVisible();
  });

  test("sold out: that delivery is skipped and refunded, and the subscription carries on", async ({ page, request }) => {
    const id = await subscribe(page);
    sql(`update shopify_variants set in_stock = false where shopify_variant_id = '3001'`);
    await renew(request, id);
    await expect.poll(() => lastOrder(id)).toBe("refunded");
    expect(subStatus(id)).toBe("active|");
    expect(notices()).toBe("This delivery was skipped");

    // Back in stock: the next one goes out as usual.
    sql(`update shopify_variants set in_stock = true where shopify_variant_id = '3001'`);
    await renew(request, id);
    await expect.poll(() => lastOrder(id)).toBe("pushed_to_shopify");
  });
});

test("the roaster sees subscribers in the dashboard", async ({ page, request }) => {
  sql(`insert into roaster_members (roaster_id, user_id, role) values ('${seed.payingRoaster.id}', '${owner}', 'staff')`);
  const start = await request.post(`${apiUrl}/trpc/subscriptions.start`, {
    headers: { authorization: `Bearer ${accessToken(seed.alice).token}` },
    data: {
      json: {
        variantId: sql("select id from shopify_variants where shopify_variant_id = '3002'"),
        quantity: 1,
        intervalWeeks: 2,
        address: { name: "Alice Smith", line1: "1 Mare St", city: "London", postcode: "E8 1AA" },
      },
    },
  });
  const { url } = (await start.json()).result.data.json;
  await request.post(url, { form: { card: "4242424242424242" }, maxRedirects: 0 });

  await signIn(page, accounts.northStarOwner, "/business");
  await expect(page).toHaveURL("/business/dashboard");
  const subscribers = page.getByRole("region", { name: `${seed.secondRoaster.name} dashboard` }).getByRole("region", { name: "Subscribers" });
  await expect(subscribers).toContainText("1 active");
  await expect(subscribers).toContainText("Alice Smith");
  await expect(subscribers).toContainText("1 × Cerrado Pulped Natural · 250g / Wholebean · every 2 weeks");
});

test("only coffees sold here can be subscribed to; signed out asks you to sign in", async ({ page }) => {
  await page.goto(kochereSubscribe);
  await expect(main(page).getByText("Sign in to subscribe.")).toBeVisible();
  await signIn(page, accounts.alice);
  await expect(page).toHaveURL("/");
  await page.goto(`/${seed.roaster.slug}/${seed.inStock.slug}/subscribe`);
  await expect(main(page).getByText(`${seed.inStock.name} can't be subscribed to here.`, { exact: false })).toBeVisible();
});

test("deleting an account cancels its subscriptions in Stripe", async ({ request }) => {
  const user = await createUser("subscriber");
  const token = accessToken({ id: user.id, email: user.email }).token;
  const start = await request.post(`${apiUrl}/trpc/subscriptions.start`, {
    headers: { authorization: `Bearer ${token}` },
    data: {
      json: {
        variantId: sql("select id from shopify_variants where shopify_variant_id = '3001'"),
        quantity: 1,
        intervalWeeks: 4,
        address: { name: "Sub Scriber", line1: "1 St", city: "Leeds", postcode: "LS1 6DT" },
      },
    },
  });
  const { url, subscriptionId } = (await start.json()).result.data.json;
  await request.post(url, { form: { card: "4242424242424242" }, maxRedirects: 0 });
  await expect.poll(() => sql(`select status from subscriptions where id = '${subscriptionId}'`)).toBe("active");

  const deleted = await request.post(`${apiUrl}/trpc/me.deleteAccount`, { headers: { authorization: `Bearer ${token}` }, data: { json: { confirm: "delete my account" } } });
  expect(deleted.status()).toBe(200);
  expect(sql(`select status || '|' || coalesce(user_id::text, 'none') from subscriptions where id = '${subscriptionId}'`)).toBe("cancelled|none");
  const stripeSub = ((await (await request.get(`${fakeStripe}/__state`)).json()).subscriptions as { metadata: { subscriptionId: string }; status: string }[]).find(
    (s) => s.metadata.subscriptionId === subscriptionId,
  );
  expect(stripeSub?.status).toBe("canceled");
});
