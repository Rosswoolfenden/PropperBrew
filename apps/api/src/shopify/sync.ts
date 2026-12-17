import { createHash } from "node:crypto";
import { and, eq, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { coffeeBeans, roasterFollows, roasters, shopifyProducts, shopifyVariants } from "@propperbrew/db";
import { slugify, type ExtractedBeanSpecs } from "@propperbrew/shared";
import { env } from "../env";
import { db } from "../lib/db";
import { pauseUndeliverableSubscriptions } from "../payments/deliverable";
import { notify } from "../lib/notify";
import { extractBeanSpecs } from "../enrichment/claude";
import { adminForRoaster } from "./admin";
import {
  fromGqlProduct,
  parseGrind,
  parseWeightG,
  PRODUCTS_QUERY,
  type GqlProductsPage,
  type NormalizedProduct,
} from "./normalize";

type Roaster = typeof roasters.$inferSelect;

const contentHash = (p: NormalizedProduct) =>
  createHash("sha256").update(`${p.title}\n${p.bodyHtml}`).digest("hex");

function specsToColumns(specs: ExtractedBeanSpecs) {
  return {
    originCountry: specs.originCountry,
    region: specs.region,
    producer: specs.producer,
    process: specs.process,
    roastLevel: specs.roastLevel,
    varietals: specs.varietals,
    altitudeMasl: specs.altitudeMasl,
    decaf: specs.decaf,
    isBlend: specs.isBlend,
    tastingNotes: specs.tastingNotes,
  };
}

/**
 * Resolve which canonical CoffeeBean a Shopify product currently represents.
 * Roasters often reuse one product for successive seasonal lots, so a *title* change means a new
 * bean (the old one is archived, keeping its reviews and recipes). Any other edit updates the same
 * bean: a reworded description isn't a new coffee. Returns a null bean for non-coffee products
 * (merch, equipment, gift cards). `settled` is false when the specs couldn't be read this time,
 * so they're tried again on the next update.
 */
async function resolveBean(
  roaster: Roaster,
  product: NormalizedProduct,
  existing: typeof shopifyProducts.$inferSelect | undefined,
): Promise<{ beanId: string | null; settled: boolean }> {
  const hash = contentHash(product);
  if (existing && existing.contentHash === hash) return { beanId: existing.coffeeBeanId, settled: true };
  const sameLot = existing?.coffeeBeanId && existing.title === product.title ? existing.coffeeBeanId : null;

  let specs: ExtractedBeanSpecs | null = null;
  if (env.ANTHROPIC_API_KEY) {
    try {
      specs = await extractBeanSpecs({
        roasterName: roaster.name,
        title: product.title,
        bodyHtml: product.bodyHtml,
        variantTitles: product.variants.map((v) => v.title),
      });
    } catch (err) {
      // A coffee we know: prices and stock still sync, and the specs are tried again next time.
      if (existing?.coffeeBeanId) {
        console.error(`Couldn't read specs for ${product.title}; syncing the rest:`, err);
        return { beanId: existing.coffeeBeanId, settled: false };
      }
      // A new product: we can't tell yet whether it's coffee, so the webhook is retried.
      throw err;
    }
    if (!specs.isCoffeeBean) return { beanId: null, settled: true };
  }

  const columns = specs ? specsToColumns(specs) : {};
  const content = { description: product.bodyHtml, imageUrl: product.imageUrl };

  if (sameLot) {
    const bean = await db.query.coffeeBeans.findFirst({ where: eq(coffeeBeans.id, sameLot), columns: { specsVerified: true } });
    // Don't clobber specs a human has verified.
    await db.update(coffeeBeans).set({ ...content, ...(bean?.specsVerified ? {} : columns) }).where(eq(coffeeBeans.id, sameLot));
    return { beanId: sameLot, settled: true };
  }

  const name = specs?.beanName?.trim() || product.title;
  const slug = slugify(name);
  const match = await db.query.coffeeBeans.findFirst({
    where: and(eq(coffeeBeans.roasterId, roaster.id), eq(coffeeBeans.slug, slug)),
  });
  let beanId: string;
  if (match) {
    await db
      .update(coffeeBeans)
      .set({ ...content, ...(match.specsVerified ? {} : columns) })
      .where(eq(coffeeBeans.id, match.id));
    beanId = match.id;
  } else {
    const [created] = await db
      .insert(coffeeBeans)
      .values({ roasterId: roaster.id, slug, name, ...content, ...columns })
      .returning({ id: coffeeBeans.id });
    beanId = created!.id;
  }

  // A new lot: the old one is archived, unless another product is still selling it.
  if (existing?.coffeeBeanId && existing.coffeeBeanId !== beanId) await archiveIfUnsold(existing.coffeeBeanId, existing.id);
  return { beanId, settled: true };
}

/**
 * Archive a coffee if none of its products is still on sale (two products can be the same coffee,
 * e.g. a bag and a bigger bag listed separately). Its subscribers stop being charged for it.
 * `except`: a product that's moving to another coffee.
 */
async function archiveIfUnsold(beanId: string, except?: string) {
  const onSale = await db.query.shopifyProducts.findFirst({
    where: and(
      eq(shopifyProducts.coffeeBeanId, beanId),
      isNull(shopifyProducts.deletedAt),
      or(isNull(shopifyProducts.status), eq(shopifyProducts.status, "active")),
      except ? ne(shopifyProducts.id, except) : undefined,
    ),
    columns: { id: true },
  });
  if (onSale) return;
  await db.update(coffeeBeans).set({ isArchived: true }).where(eq(coffeeBeans.id, beanId));
  await pauseUndeliverableSubscriptions(db, { beanIds: [beanId] });
}

/**
 * "New from Hackney Heights": tell the roaster's followers about a coffee the first time it's on
 * sale, whether that's when it's created or when a draft is published later. Once per coffee.
 */
async function announceIfNew(roaster: Roaster, beanId: string) {
  const bean = await db.query.coffeeBeans.findFirst({ where: eq(coffeeBeans.id, beanId), columns: { name: true, slug: true, isArchived: true, announcedAt: true } });
  if (!bean || bean.announcedAt || bean.isArchived) return;
  const buyable = await db.query.shopifyVariants.findFirst({
    where: and(eq(shopifyVariants.coffeeBeanId, beanId), or(eq(shopifyVariants.inStock, true), eq(shopifyVariants.alwaysAvailable, true))),
    columns: { id: true },
  });
  if (!buyable) return;
  // Claimed first, so two syncs at once announce it once.
  const [claimed] = await db
    .update(coffeeBeans)
    .set({ announcedAt: new Date() })
    .where(and(eq(coffeeBeans.id, beanId), isNull(coffeeBeans.announcedAt)))
    .returning({ id: coffeeBeans.id });
  if (!claimed) return;
  const followers = await db.select({ userId: roasterFollows.userId }).from(roasterFollows).where(eq(roasterFollows.roasterId, roaster.id));
  await notify(
    db,
    followers.map((f) => f.userId),
    { kind: "new_coffee", title: `New from ${roaster.name}`, body: `${bean.name} has just arrived.`, path: `/bean/${roaster.slug}/${bean.slug}` },
  );
}

/** Upsert a product + its variants. Called from webhooks and the install backfill. */
export async function syncProduct(roaster: Roaster, product: NormalizedProduct): Promise<void> {
  const existing = await db.query.shopifyProducts.findFirst({
    where: and(
      eq(shopifyProducts.roasterId, roaster.id),
      eq(shopifyProducts.shopifyProductId, product.shopifyProductId),
    ),
  });

  // Older than what we have (it arrived late, or is a retry), or from before the product was
  // deleted: ignore it, or it would bring back old prices or the deleted coffee.
  if (existing && product.updatedAt) {
    if (existing.shopifyUpdatedAt && product.updatedAt < existing.shopifyUpdatedAt) return;
    if (existing.deletedAt && product.updatedAt <= existing.deletedAt) return;
  }

  const { beanId, settled } = await resolveBean(roaster, product, existing);
  const active = product.status === null || product.status === "active";
  // Specs not read this time: keep the old hash, so the next update tries again.
  const hash = settled ? contentHash(product) : (existing?.contentHash ?? null);
  const shopifyUpdatedAt = product.updatedAt ?? existing?.shopifyUpdatedAt ?? null;

  const [row] = await db
    .insert(shopifyProducts)
    .values({
      roasterId: roaster.id,
      shopifyProductId: product.shopifyProductId,
      coffeeBeanId: beanId,
      handle: product.handle,
      title: product.title,
      status: product.status,
      contentHash: hash,
      shopifyUpdatedAt,
    })
    .onConflictDoUpdate({
      target: [shopifyProducts.roasterId, shopifyProducts.shopifyProductId],
      set: {
        coffeeBeanId: beanId,
        handle: product.handle,
        title: product.title,
        status: product.status,
        contentHash: hash,
        shopifyUpdatedAt,
        deletedAt: null,
      },
    })
    .returning({ id: shopifyProducts.id });

  if (beanId) {
    // On sale again, or drafted/archived on Shopify (archived here only if no other product sells it).
    if (active) await db.update(coffeeBeans).set({ isArchived: false }).where(eq(coffeeBeans.id, beanId));
    else await archiveIfUnsold(beanId);
  }

  for (const v of product.variants) {
    const texts = [...v.options, v.title];
    const values = {
      shopifyProductRowId: row!.id,
      coffeeBeanId: beanId,
      shopifyVariantId: v.shopifyVariantId,
      shopifyInventoryItemId: v.inventoryItemId,
      title: v.title,
      weightG: parseWeightG(texts),
      grindOption: parseGrind(texts),
      pricePence: v.pricePence,
      inStock: active && v.inStock,
      alwaysAvailable: v.alwaysAvailable,
    };
    const { shopifyVariantId: _, ...update } = values;
    await db.insert(shopifyVariants).values(values).onConflictDoUpdate({ target: shopifyVariants.shopifyVariantId, set: update });
  }

  if (beanId) await announceIfNew(roaster, beanId).catch((err) => console.error("Couldn't tell followers about a new coffee:", err));

  // Variants removed on Shopify: keep the row (order history references it) but make it unbuyable,
  // including roast-to-order ones that never run out.
  const liveIds = product.variants.map((v) => v.shopifyVariantId);
  await db
    .update(shopifyVariants)
    .set({ inStock: false, alwaysAvailable: false })
    .where(
      and(
        eq(shopifyVariants.shopifyProductRowId, row!.id),
        liveIds.length ? notInArray(shopifyVariants.shopifyVariantId, liveIds) : undefined,
      ),
    );
}

/** products/delete: archive the bean (reviews & recipes stay live) and disable buying. */
export async function archiveProduct(roasterId: string, shopifyProductId: string): Promise<void> {
  const [product] = await db
    .update(shopifyProducts)
    .set({ deletedAt: new Date() })
    .where(and(eq(shopifyProducts.roasterId, roasterId), eq(shopifyProducts.shopifyProductId, shopifyProductId)))
    .returning();
  if (!product) return;
  await db.update(shopifyVariants).set({ inStock: false, alwaysAvailable: false }).where(eq(shopifyVariants.shopifyProductRowId, product.id));
  if (product.coffeeBeanId) await archiveIfUnsold(product.coffeeBeanId);
}

/** inventory_levels/update only identifies the inventory item, not the variant. */
export async function syncInventoryLevel(inventoryItemId: string, available: number | null): Promise<void> {
  await db
    .update(shopifyVariants)
    .set({ inStock: sql`${shopifyVariants.alwaysAvailable} or ${(available ?? 0) > 0}` })
    .where(eq(shopifyVariants.shopifyInventoryItemId, inventoryItemId));
}

/** Initial import after install. */
export async function backfillProducts(roasterId: string): Promise<number> {
  const roaster = await db.query.roasters.findFirst({ where: eq(roasters.id, roasterId) });
  if (!roaster) throw new Error(`Unknown roaster ${roasterId}`);
  const gql = await adminForRoaster(roasterId);
  let cursor: string | null = null;
  let count = 0;
  do {
    const page: GqlProductsPage = await gql<GqlProductsPage>(PRODUCTS_QUERY, { cursor });
    for (const node of page.products.nodes) {
      try {
        await syncProduct(roaster, fromGqlProduct(node));
        count++;
      } catch (err) {
        console.error(`Backfill: failed to sync product ${node.legacyResourceId} for ${roaster.slug}`, err);
      }
    }
    cursor = page.products.pageInfo.hasNextPage ? page.products.pageInfo.endCursor : null;
  } while (cursor);
  return count;
}
