/**
 * Shopify webhooks arriving the way they really do: late, out of order, for drafts published later,
 * for two products that are the same coffee, and for orders being fulfilled.
 */
import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { apiEnv, apiUrl, seed, sql } from "../fixtures";

const SHOP = "hackney-heights.myshopify.com";
const HACKNEY = "00000000-0000-4000-8000-000000000110";

/** A webhook from (fake) Shopify, signed with the app's secret like the real thing. */
async function webhook(request: APIRequestContext, topic: string, payload: object) {
  const body = JSON.stringify(payload);
  const res = await request.post(`${apiUrl}/webhooks/shopify/${topic.split("/")[0]}`, {
    headers: {
      "content-type": "application/json",
      "x-shopify-hmac-sha256": createHmac("sha256", apiEnv.SHOPIFY_API_SECRET).update(body, "utf8").digest("base64"),
      "x-shopify-topic": topic,
      "x-shopify-shop-domain": SHOP,
      "x-shopify-event-id": `evt-${Date.now()}-${Math.random()}`,
    },
    data: body,
  });
  expect(res.status()).toBe(200);
}
/** Wait for the API to finish with every webhook it has been sent (they're processed after replying). */
const settled = () => expect.poll(() => sql(`select count(*) from webhook_events where processed_at is null`)).toBe("0");

const product = (id: number, title: string, at: string, extra: object = {}) => ({
  id,
  title,
  handle: title.toLowerCase().replace(/\s+/g, "-"),
  status: "active",
  updated_at: at,
  body_html: `<p>${title}.</p>`,
  variants: [{ id: id * 10, title: "250g", price: "15.00", option1: "250g", inventory_management: null }],
  ...extra,
});
const bean = (slug: string) => sql(`select is_archived || '|' || (announced_at is not null) from coffee_beans where roaster_id = '${HACKNEY}' and slug = '${slug}'`);
const announced = () => sql(`select count(*) from notifications where user_id = '${seed.alice.id}' and kind = 'new_coffee'`);

const cleanUp = () =>
  sql(`delete from notifications where user_id = '${seed.alice.id}';
       delete from roaster_follows where user_id = '${seed.alice.id}';
       delete from shopify_products where shopify_product_id in ('7801', '7802', '7803', '7804');
       delete from coffee_beans where roaster_id = '${HACKNEY}' and slug in ('yirgacheffe-draft', 'late-arrival', 'sidamo');
       delete from checkouts where id = '00000000-0000-4000-8000-00000000c055';`);
test.beforeEach(() => {
  cleanUp();
  sql(`insert into roaster_follows (user_id, roaster_id) values ('${seed.alice.id}', '${HACKNEY}')`);
});
test.afterAll(cleanUp);

test("a draft published later is announced then, once", async ({ request }) => {
  await webhook(request, "products/create", product(7801, "Yirgacheffe Draft", "2026-12-01T10:00:00Z", { status: "draft" }));
  await settled();
  expect(bean("yirgacheffe-draft")).toBe("true|false");
  expect(announced()).toBe("0");

  await webhook(request, "products/update", product(7801, "Yirgacheffe Draft", "2026-12-02T10:00:00Z"));
  await settled();
  expect(bean("yirgacheffe-draft")).toBe("false|true");
  expect(announced()).toBe("1");

  await webhook(request, "products/update", product(7801, "Yirgacheffe Draft", "2026-12-03T10:00:00Z", { body_html: "<p>Now with notes.</p>" }));
  await settled();
  expect(announced()).toBe("1");
});

test("an update that arrives late changes nothing, and can't bring a deleted coffee back", async ({ request }) => {
  await webhook(request, "products/create", product(7802, "Late Arrival", "2026-12-05T10:00:00Z"));
  await settled();
  // An older version (£9) turns up after the newer one (£15).
  await webhook(request, "products/update", product(7802, "Late Arrival", "2026-12-04T10:00:00Z", { variants: [{ id: 78020, title: "250g", price: "9.00", option1: "250g" }] }));
  await settled();
  expect(sql(`select price_pence from shopify_variants where shopify_variant_id = '78020'`)).toBe("1500");

  await webhook(request, "products/delete", { id: 7802 });
  await settled();
  expect(bean("late-arrival")).toMatch(/^true\|/);
  // A retry of an update from before the delete.
  await webhook(request, "products/update", product(7802, "Late Arrival", "2026-12-06T10:00:00Z"));
  await settled();
  expect(bean("late-arrival")).toMatch(/^true\|/);
  expect(sql(`select deleted_at is not null from shopify_products where shopify_product_id = '7802'`)).toBe("t");
});

test("two products of the same coffee: it's archived only when neither is on sale", async ({ request }) => {
  await webhook(request, "products/create", product(7803, "Sidamo", "2026-12-05T10:00:00Z"));
  await webhook(request, "products/create", product(7804, "Sidamo", "2026-12-05T10:00:00Z"));
  await settled();
  expect(sql(`select count(distinct coffee_bean_id) from shopify_products where shopify_product_id in ('7803', '7804')`)).toBe("1");

  await webhook(request, "products/update", product(7803, "Sidamo", "2026-12-06T10:00:00Z", { status: "draft" }));
  await settled();
  expect(bean("sidamo")).toMatch(/^false\|/);
  await webhook(request, "products/delete", { id: 7804 });
  await settled();
  expect(bean("sidamo")).toMatch(/^true\|/);
});

test("fulfilment news finds our order, only moves it forward, and tells the customer", async ({ request }) => {
  // A paid order already in Hackney Heights' Shopify (as #5555).
  sql(`insert into checkouts (id, user_id, status, total_pence, email, shipping_address, paid_at)
         values ('00000000-0000-4000-8000-00000000c055', '${seed.alice.id}', 'paid', 1795, 'alice@example.com', '{"name":"Alice","line1":"1 Mare Street","city":"London","postcode":"E8 1AA"}', now());
       insert into orders (checkout_id, user_id, roaster_id, status, subtotal_pence, shipping_pence, platform_fee_pence, shopify_order_id, shopify_order_name)
         values ('00000000-0000-4000-8000-00000000c055', '${seed.alice.id}', '${HACKNEY}', 'pushed_to_shopify', 1400, 395, 168, 'gid://shopify/Order/5555', '#5555');`);
  const status = () => sql(`select status from orders where checkout_id = '00000000-0000-4000-8000-00000000c055'`);

  await webhook(request, "fulfillments/create", { id: 1, order_id: 5555 });
  await webhook(request, "orders/fulfilled", { id: 5555 });
  await settled();
  expect(status()).toBe("fulfilled");
  expect(sql(`select title from notifications where user_id = '${seed.alice.id}' and kind = 'order_shipped'`)).toBe("Your beans are on the way ☕");

  // A "partially fulfilled" arriving late doesn't undo it.
  await webhook(request, "orders/partially_fulfilled", { id: 5555 });
  await settled();
  expect(status()).toBe("fulfilled");
});
