import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  ACCOUNT_TYPES,
  BREW_METHODS,
  GRIND_OPTIONS,
  ORDER_STATUSES,
  REPORT_REASONS,
  REPORT_TARGETS,
  UPLOAD_KINDS,
  NOTIFICATION_KINDS,
  SUBSCRIPTION_STATUSES,
  PROCESSES,
  ROAST_LEVELS,
  ROASTER_ROLES,
  type FlavourScores,
  type RecipeStep,
  type ShippingAddress,
} from "@propperbrew/shared";

export const processEnum = pgEnum("process", PROCESSES);
export const roastLevelEnum = pgEnum("roast_level", ROAST_LEVELS);
export const brewMethodEnum = pgEnum("brew_method", BREW_METHODS);
export const grindOptionEnum = pgEnum("grind_option", GRIND_OPTIONS);
export const orderStatusEnum = pgEnum("order_status", ORDER_STATUSES);
export const accountTypeEnum = pgEnum("account_type", ACCOUNT_TYPES);
export const roasterRoleEnum = pgEnum("roaster_role", ROASTER_ROLES);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** App user profile. `id` is the Supabase auth.users id. */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name"),
  /** A line about them and their coffee, shown under their name on their profile. */
  bio: text("bio"),
  avatarUrl: text("avatar_url"),
  /** Default gear, used to pre-filter recipes ("show me Comandante recipes"). */
  defaultGrinder: text("default_grinder"),
  defaultBrewMethod: brewMethodEnum("default_brew_method"),
  expoPushToken: text("expo_push_token"),
  /** Set from sign-up metadata by public.handle_new_user(). */
  accountType: accountTypeEnum("account_type").notNull().default("consumer"),
  ...timestamps,
});

export const roasters = pgTable(
  "roasters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    city: text("city"),
    bio: text("bio"),
    /** The roaster's philosophy, shown as a pull quote on their page. */
    tagline: text("tagline"),
    establishedYear: smallint("established_year"),
    /** Where to visit the roastery, if they welcome visitors. */
    address: text("address"),
    /** Their page's hero photo: one of their own coffee photos, picked in the dashboard. */
    heroImageUrl: text("hero_image_url"),
    logoUrl: text("logo_url"),
    websiteUrl: text("website_url"),
    /** e.g. "test-uk-roaster.myshopify.com" */
    shopifyDomain: text("shopify_domain").unique(),
    /** AES-256-GCM encrypted offline access token (see apps/api/src/lib/crypto.ts). */
    shopifyAccessTokenEnc: text("shopify_access_token_enc"),
    shopifyScopes: text("shopify_scopes"),
    shopifyInstalledAt: timestamp("shopify_installed_at", { withTimezone: true }),
    shopifyUninstalledAt: timestamp("shopify_uninstalled_at", { withTimezone: true }),
    /** ISO weekdays the roaster roasts/dispatches on (1 = Monday). */
    roastDays: smallint("roast_days").array().notNull().default(sql`'{}'::smallint[]`),
    shippingFlatPence: integer("shipping_flat_pence"),
    freeShippingThresholdPence: integer("free_shipping_threshold_pence"),
    /** Stripe Connect account for Option 2 (marketplace checkout). */
    stripeAccountId: text("stripe_account_id"),
    /** Stripe says the account can take charges and receive payouts: their coffees can go in the basket. */
    stripePayoutsEnabled: boolean("stripe_payouts_enabled").notNull().default(false),
    commissionBps: integer("commission_bps").notNull().default(1200),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [check("commission_bps_range", sql`${t.commissionBps} between 0 and 5000`)],
);

/** People who run a roaster on PropperBrew. Added when they connect, or sign in with, the roaster's Shopify store. */
export const roasterMembers = pgTable(
  "roaster_members",
  {
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    role: roasterRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.roasterId, t.userId] }),
    index("roaster_members_user_idx").on(t.userId),
    // One owner per roaster: two people joining at once can't both become it.
    uniqueIndex("roaster_members_one_owner").on(t.roasterId).where(sql`${t.role} = 'owner'`),
  ],
);

/**
 * The canonical coffee: what people review, log and write recipes for.
 * Survives Shopify products being deleted or reused.
 */
export const coffeeBeans = pgTable(
  "coffee_beans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    originCountry: text("origin_country"),
    region: text("region"),
    producer: text("producer"),
    process: processEnum("process"),
    roastLevel: roastLevelEnum("roast_level"),
    varietals: text("varietals").array().notNull().default(sql`'{}'::text[]`),
    altitudeMasl: integer("altitude_masl"),
    decaf: boolean("decaf").notNull().default(false),
    isBlend: boolean("is_blend").notNull().default(false),
    /** Roaster-declared tasting notes. */
    tastingNotes: text("tasting_notes").array().notNull().default(sql`'{}'::text[]`),
    /** Rolling community aggregates, recomputed when reviews change. */
    avgRating: integer("avg_rating"),
    reviewCount: integer("review_count").notNull().default(0),
    avgFlavourScores: jsonb("avg_flavour_scores").$type<FlavourScores>(),
    /** Set when the lot sells out / is deleted on Shopify. Page stays live; buy button hides. */
    isArchived: boolean("is_archived").notNull().default(false),
    /** When followers were told about it ("New from…"), once it was first on sale. */
    announcedAt: timestamp("announced_at", { withTimezone: true }),
    /** True once a human has checked the LLM-extracted specs. */
    specsVerified: boolean("specs_verified").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("coffee_beans_roaster_slug_idx").on(t.roasterId, t.slug),
    index("coffee_beans_origin_idx").on(t.originCountry),
    index("coffee_beans_search_idx").using(
      "gin",
      sql`to_tsvector('english', ${t.name} || ' ' || coalesce(${t.originCountry}, '') || ' ' || coalesce(${t.region}, ''))`,
    ),
  ],
);

/** A Shopify product we've seen, linked to the bean it currently represents. */
export const shopifyProducts = pgTable(
  "shopify_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id, { onDelete: "cascade" }),
    /** Numeric Shopify product id as a string (from webhook payload `id`). */
    shopifyProductId: text("shopify_product_id").notNull(),
    coffeeBeanId: uuid("coffee_bean_id").references(() => coffeeBeans.id, { onDelete: "set null" }),
    handle: text("handle"),
    title: text("title").notNull(),
    status: text("status"),
    /** Hash of title+body_html so we only re-run LLM enrichment when content changes. */
    contentHash: text("content_hash"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** Shopify's updated_at for the version synced, so an older update arriving late is ignored. */
    shopifyUpdatedAt: timestamp("shopify_updated_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("shopify_products_roaster_product_idx").on(t.roasterId, t.shopifyProductId)],
);

/** The buyable link: a specific weight/grind of a bean on a roaster's Shopify. */
export const shopifyVariants = pgTable(
  "shopify_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopifyProductRowId: uuid("shopify_product_row_id")
      .notNull()
      .references(() => shopifyProducts.id, { onDelete: "cascade" }),
    coffeeBeanId: uuid("coffee_bean_id").references(() => coffeeBeans.id, { onDelete: "set null" }),
    shopifyVariantId: text("shopify_variant_id").notNull().unique(),
    /** inventory_levels/update webhooks only carry inventory_item_id. */
    shopifyInventoryItemId: text("shopify_inventory_item_id"),
    title: text("title").notNull(),
    weightG: integer("weight_g"),
    grindOption: grindOptionEnum("grind_option").notNull().default("unknown"),
    pricePence: integer("price_pence").notNull(),
    inStock: boolean("in_stock").notNull().default(true),
    /** Untracked inventory or "continue selling when out of stock" (roast-to-order). */
    alwaysAvailable: boolean("always_available").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("shopify_variants_bean_idx").on(t.coffeeBeanId),
    index("shopify_variants_inventory_item_idx").on(t.shopifyInventoryItemId),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    coffeeBeanId: uuid("coffee_bean_id")
      .notNull()
      .references(() => coffeeBeans.id, { onDelete: "cascade" }),
    /** 10–50, i.e. rating × 10. */
    rating: smallint("rating").notNull(),
    tastingNotes: text("tasting_notes").array().notNull().default(sql`'{}'::text[]`),
    body: text("body"),
    flavourScores: jsonb("flavour_scores").$type<FlavourScores>(),
    photoUrl: text("photo_url"),
    brewMethod: brewMethodEnum("brew_method"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("reviews_user_bean_idx").on(t.userId, t.coffeeBeanId),
    index("reviews_bean_idx").on(t.coffeeBeanId, t.createdAt),
    check("reviews_rating_range", sql`${t.rating} between 10 and 50`),
  ],
);

export const brewRecipes = pgTable(
  "brew_recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Author: a community member, or (for the roaster's own recommendation) the roaster. Exactly one is set. */
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "cascade" }),
    roasterId: uuid("roaster_id").references(() => roasters.id, { onDelete: "cascade" }),
    coffeeBeanId: uuid("coffee_bean_id")
      .notNull()
      .references(() => coffeeBeans.id, { onDelete: "cascade" }),
    brewMethod: brewMethodEnum("brew_method").notNull(),
    /** Grams × 10 to keep 15.5g exact. */
    coffeeDoseDg: integer("coffee_dose_dg").notNull(),
    waterWeightG: integer("water_weight_g").notNull(),
    waterTempC: smallint("water_temp_c"),
    grinderModel: text("grinder_model"),
    /** Normalised (lowercased, trimmed) for filtering. */
    grinderKey: text("grinder_key"),
    grindSetting: text("grind_setting"),
    /**
     * The grinder from our list (`GRINDERS` in shared) and the setting as a number on it, when we
     * know both, so the grind can be put in microns and translated to other grinders. Microns are
     * worked out when read, so correcting a grinder's figures corrects every recipe.
     */
    grinderId: text("grinder_id"),
    grindValue: real("grind_value"),
    totalBrewTimeSeconds: integer("total_brew_time_seconds"),
    steps: jsonb("steps").$type<RecipeStep[]>().notNull().default([]),
    notes: text("notes"),
    upvotesCount: integer("upvotes_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("brew_recipes_bean_method_idx").on(t.coffeeBeanId, t.brewMethod, t.upvotesCount),
    index("brew_recipes_bean_grinder_idx").on(t.coffeeBeanId, t.grinderKey),
    check("brew_recipes_one_author", sql`(${t.userId} is null) <> (${t.roasterId} is null)`),
  ],
);

export const recipeVotes = pgTable(
  "recipe_votes",
  {
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => brewRecipes.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.userId] })],
);

/** The user's virtual shelf: bags they own, with roast date for rest-window notifications. */
export const shelfEntries = pgTable(
  "shelf_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    coffeeBeanId: uuid("coffee_bean_id")
      .notNull()
      .references(() => coffeeBeans.id, { onDelete: "cascade" }),
    roastDate: date("roast_date", { mode: "date" }),
    openedDate: date("opened_date", { mode: "date" }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    peakNotifiedAt: timestamp("peak_notified_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("shelf_entries_user_idx").on(t.userId, t.finishedAt)],
);

/** Reviews of a roaster as a whole (Stitch "Rate Roaster"). One per person per roaster; posting again edits it. */
export const roasterReviews = pgTable(
  "roaster_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id, { onDelete: "cascade" }),
    rating: smallint("rating").notNull(),
    traceability: smallint("traceability"),
    shipping: smallint("shipping"),
    body: text("body"),
    notes: text("notes").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("roaster_reviews_once_idx").on(t.userId, t.roasterId),
    index("roaster_reviews_roaster_idx").on(t.roasterId, t.createdAt),
    check("roaster_reviews_scores", sql`${t.rating} between 1 and 5 and coalesce(${t.traceability}, 1) between 1 and 5 and coalesce(${t.shipping}, 1) between 1 and 5`),
  ],
);

/** People following a roaster, to hear about its new coffees. */
export const roasterFollows = pgTable(
  "roaster_follows",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roasterId] }), index("roaster_follows_roaster_idx").on(t.roasterId)],
);

/** Someone's notifications, newest first: the in-app list, and what was pushed to their phone. */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** The app screen it opens, e.g. "/bean/north-star/el-diviso". */
    path: text("path").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/** Someone's brew journal: each brew, from which bag, following which recipe, and how it came out. */
export const brews = pgTable(
  "brews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    coffeeBeanId: uuid("coffee_bean_id")
      .notNull()
      .references(() => coffeeBeans.id, { onDelete: "cascade" }),
    shelfEntryId: uuid("shelf_entry_id").references(() => shelfEntries.id, { onDelete: "set null" }),
    recipeId: uuid("recipe_id").references(() => brewRecipes.id, { onDelete: "set null" }),
    brewMethod: brewMethodEnum("brew_method").notNull(),
    /** Decigrams, as in brew_recipes. */
    coffeeDoseDg: integer("coffee_dose_dg").notNull(),
    waterWeightG: integer("water_weight_g").notNull(),
    waterTempC: smallint("water_temp_c"),
    grinderModel: text("grinder_model"),
    grindSetting: text("grind_setting"),
    totalBrewTimeSeconds: integer("total_brew_time_seconds"),
    rating: smallint("rating"),
    notes: text("notes"),
    brewedAt: timestamp("brewed_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index("brews_user_idx").on(t.userId, t.brewedAt),
    check("brews_rating_range", sql`${t.rating} between 1 and 5`),
  ],
);

/** Photos people upload (avatars, review photos, roaster logos). Attaching one checks it's theirs. */
export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: UPLOAD_KINDS }).notNull(),
    url: text("url").notNull().unique(),
    ...timestamps,
  },
  (t) => [index("uploads_user_idx").on(t.userId, t.kind)],
);

/**
 * Someone reporting a review, recipe or profile. Read by a person (see README, "Reports"); one
 * report per person per thing, so reporting again just updates it.
 */
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    targetType: text("target_type", { enum: REPORT_TARGETS }).notNull(),
    targetId: uuid("target_id").notNull(),
    reason: text("reason", { enum: REPORT_REASONS }).notNull(),
    note: text("note"),
    /** open until someone has looked at it. */
    status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("reports_once_idx").on(t.reporterId, t.targetType, t.targetId),
    index("reports_open_idx").on(t.status, t.createdAt),
  ],
);

/** A person's basket: coffees from any roaster that takes payment through PropperBrew. */
export const basketItems = pgTable(
  "basket_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    shopifyVariantRowId: uuid("shopify_variant_row_id")
      .notNull()
      .references(() => shopifyVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.shopifyVariantRowId] }), check("basket_quantity_range", sql`${t.quantity} between 1 and 20`)],
);

/**
 * A coffee delivered every few weeks (Stripe Billing). Each paid invoice becomes a checkout with
 * one order, fulfilled like any other (payout to the roaster, order in their Shopify).
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Null once the person deletes their account (Stripe cancels it). */
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id),
    shopifyVariantRowId: uuid("shopify_variant_row_id")
      .notNull()
      .references(() => shopifyVariants.id),
    title: text("title").notNull(),
    quantity: integer("quantity").notNull(),
    intervalWeeks: smallint("interval_weeks").notNull(),
    /** Price per delivery at sign-up (coffee and delivery), fixed for the life of the subscription. */
    unitPricePence: integer("unit_price_pence").notNull(),
    shippingPence: integer("shipping_pence").notNull(),
    email: text("email").notNull(),
    shippingAddress: jsonb("shipping_address").$type<ShippingAddress>().notNull(),
    status: text("status", { enum: SUBSCRIPTION_STATUSES }).notNull().default("pending"),
    stripeSessionId: text("stripe_session_id").unique(),
    stripeSubscriptionId: text("stripe_subscription_id").unique(),
    stripeCustomerId: text("stripe_customer_id"),
    /** When the next delivery is paid for (Stripe's current period end). */
    nextDeliveryAt: timestamp("next_delivery_at", { withTimezone: true }),
    /** Paused by us, not them: why (the coffee was withdrawn, the roaster stopped selling here). */
    pausedReason: text("paused_reason"),
    ...timestamps,
  },
  (t) => [index("subscriptions_user_idx").on(t.userId), index("subscriptions_roaster_idx").on(t.roasterId, t.status)],
);

/** One payment (a Stripe Checkout Session) covering an order per roaster. */
export const checkouts = pgTable(
  "checkouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Null once the person deletes their account: the order itself is kept for the roaster's records. */
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    /** open → paid, or open → expired if they never paid. */
    status: text("status", { enum: ["open", "paid", "expired"] }).notNull().default("open"),
    totalPence: integer("total_pence").notNull(),
    email: text("email").notNull(),
    shippingAddress: jsonb("shipping_address").$type<ShippingAddress>().notNull(),
    stripeSessionId: text("stripe_session_id").unique(),
    /** A subscription delivery: the subscription, and the Stripe invoice that paid for it. */
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, { onDelete: "set null" }),
    stripeInvoiceId: text("stripe_invoice_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    /** The charge that paid for it: each roaster's transfer is made from it. */
    stripeChargeId: text("stripe_charge_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Given back to the customer so far (refunds, or a dispute they won), in pence. */
    refundedPence: integer("refunded_pence").notNull().default(0),
    /** A card dispute: "open" while it's decided, then "won" or "lost". */
    disputeStatus: text("dispute_status", { enum: ["open", "won", "lost"] }),
    ...timestamps,
  },
  (t) => [index("checkouts_user_idx").on(t.userId, t.createdAt)],
);

/** Marketplace orders (Option 2). One per roaster per checkout; grouped by checkoutId. */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkoutId: uuid("checkout_id")
      .notNull()
      .references(() => checkouts.id, { onDelete: "cascade" }),
    /** Null once the person deletes their account (see checkouts.userId). */
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    roasterId: uuid("roaster_id")
      .notNull()
      .references(() => roasters.id),
    status: orderStatusEnum("status").notNull().default("pending_payment"),
    subtotalPence: integer("subtotal_pence").notNull(),
    shippingPence: integer("shipping_pence").notNull(),
    platformFeePence: integer("platform_fee_pence").notNull(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripeTransferId: text("stripe_transfer_id"),
    shopifyOrderId: text("shopify_order_id"),
    shopifyOrderName: text("shopify_order_name"),
    shippingAddress: jsonb("shipping_address"),
    /** Paying the roaster or creating their Shopify order failed: why, and how many tries so far. */
    lastError: text("last_error"),
    attempts: integer("attempts").notNull().default(0),
    /** Not retried before this (backing off after a failure). */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    /** Taken back from the roaster's payout after a refund or a lost dispute, in pence. */
    reversedPence: integer("reversed_pence").notNull().default(0),
    /** Someone's sending it right now, until this: nobody else does meanwhile, so it's never sent twice. */
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("orders_checkout_idx").on(t.checkoutId),
    index("orders_roaster_idx").on(t.roasterId, t.createdAt),
    uniqueIndex("orders_shopify_order_idx").on(t.roasterId, t.shopifyOrderId),
  ],
);

export const orderLines = pgTable("order_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  shopifyVariantRowId: uuid("shopify_variant_row_id")
    .notNull()
    .references(() => shopifyVariants.id),
  quantity: integer("quantity").notNull(),
  unitPricePence: integer("unit_price_pence").notNull(),
  /** What was bought, as it read at the time ("El Diviso Pink Bourbon · 250g / Wholebean"). */
  title: text("title").notNull(),
});

/** Idempotency log for Shopify webhooks (Shopify retries and can deliver duplicates). */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    /** X-Shopify-Event-Id header. */
    eventId: text("event_id").primaryKey(),
    shopDomain: text("shop_domain").notNull(),
    topic: text("topic").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    /** Being processed until then: the sweeper and the first try don't both run it. */
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    error: text("error"),
  },
  (t) => [index("webhook_events_unprocessed_idx").on(t.receivedAt).where(sql`${t.processedAt} is null`)],
);

// --- Relations (for db.query.* relational API) ---

export const roastersRelations = relations(roasters, ({ many }) => ({
  beans: many(coffeeBeans),
  members: many(roasterMembers),
}));

export const roasterMembersRelations = relations(roasterMembers, ({ one }) => ({
  roaster: one(roasters, { fields: [roasterMembers.roasterId], references: [roasters.id] }),
  user: one(profiles, { fields: [roasterMembers.userId], references: [profiles.id] }),
}));

export const coffeeBeansRelations = relations(coffeeBeans, ({ one, many }) => ({
  roaster: one(roasters, { fields: [coffeeBeans.roasterId], references: [roasters.id] }),
  variants: many(shopifyVariants),
  reviews: many(reviews),
  recipes: many(brewRecipes),
}));

export const shopifyProductsRelations = relations(shopifyProducts, ({ one, many }) => ({
  roaster: one(roasters, { fields: [shopifyProducts.roasterId], references: [roasters.id] }),
  bean: one(coffeeBeans, { fields: [shopifyProducts.coffeeBeanId], references: [coffeeBeans.id] }),
  variants: many(shopifyVariants),
}));

export const shopifyVariantsRelations = relations(shopifyVariants, ({ one }) => ({
  product: one(shopifyProducts, {
    fields: [shopifyVariants.shopifyProductRowId],
    references: [shopifyProducts.id],
  }),
  bean: one(coffeeBeans, { fields: [shopifyVariants.coffeeBeanId], references: [coffeeBeans.id] }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  user: one(profiles, { fields: [reviews.userId], references: [profiles.id] }),
  bean: one(coffeeBeans, { fields: [reviews.coffeeBeanId], references: [coffeeBeans.id] }),
}));

export const brewRecipesRelations = relations(brewRecipes, ({ one }) => ({
  user: one(profiles, { fields: [brewRecipes.userId], references: [profiles.id] }),
  roaster: one(roasters, { fields: [brewRecipes.roasterId], references: [roasters.id] }),
  bean: one(coffeeBeans, { fields: [brewRecipes.coffeeBeanId], references: [coffeeBeans.id] }),
}));

export const shelfEntriesRelations = relations(shelfEntries, ({ one }) => ({
  bean: one(coffeeBeans, { fields: [shelfEntries.coffeeBeanId], references: [coffeeBeans.id] }),
}));

export const brewsRelations = relations(brews, ({ one }) => ({
  bean: one(coffeeBeans, { fields: [brews.coffeeBeanId], references: [coffeeBeans.id] }),
  recipe: one(brewRecipes, { fields: [brews.recipeId], references: [brewRecipes.id] }),
}));
