import { z } from "zod";
import { BrewMethod, Process, RoastLevel } from "./enums";

/** 1.0 – 5.0 in 0.1 increments, stored as an integer 10–50 in the DB. */
export const Rating = z
  .number()
  .min(1)
  .max(5)
  .refine((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-6, { message: "Rating must be in 0.1 increments" });

/** The review's sensory profile (Stitch "Review Coffee"): each scored 1–5, each optional. */
export const SENSORY_DIMENSIONS = ["acidity", "sweetness", "body", "aftertaste", "balance"] as const;
export type SensoryDimension = (typeof SENSORY_DIMENSIONS)[number];

const SensoryScore = z.number().int().min(1).max(5);
export const FlavourScores = z.object({
  acidity: SensoryScore.optional(),
  sweetness: SensoryScore.optional(),
  body: SensoryScore.optional(),
  aftertaste: SensoryScore.optional(),
  balance: SensoryScore.optional(),
});
export type FlavourScores = z.infer<typeof FlavourScores>;

export const CreateReviewInput = z.object({
  coffeeBeanId: z.uuid(),
  rating: Rating,
  tastingNotes: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  body: z.string().trim().max(4000).optional(),
  flavourScores: FlavourScores.optional(),
  /** One of their own uploaded photos (kind "review"); left out to have none. */
  photoUrl: z.url().nullable().optional(),
  brewMethod: BrewMethod.optional(),
});
export type CreateReviewInput = z.infer<typeof CreateReviewInput>;

export const RecipeStep = z.object({
  /** Seconds from start of brew. */
  time: z.number().int().min(0).max(60 * 60 * 24),
  /** Cumulative water weight in grams at the end of this step. */
  water: z.number().min(0).max(5000).optional(),
  /** Short heading for the step, e.g. "The bloom". */
  title: z.string().trim().max(60).optional(),
  note: z.string().trim().max(200).optional(),
});
export type RecipeStep = z.infer<typeof RecipeStep>;

export const CreateBrewRecipeInput = z
  .object({
    coffeeBeanId: z.uuid(),
    brewMethod: BrewMethod,
    coffeeDoseG: z.number().positive().max(100),
    waterWeightG: z.number().positive().max(5000),
    waterTempC: z.number().min(0).max(100).optional(),
    grinderModel: z.string().trim().max(80).optional(),
    grindSetting: z.string().trim().max(40).optional(),
    totalBrewTimeSeconds: z.number().int().positive().max(60 * 60 * 24).optional(),
    steps: z.array(RecipeStep).max(30).default([]),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((r) => r.steps.every((s, i, all) => i === 0 || s.time >= all[i - 1]!.time), {
    message: "Steps must be in chronological order",
    path: ["steps"],
  });
export type CreateBrewRecipeInput = z.infer<typeof CreateBrewRecipeInput>;

export const ListRecipesInput = z.object({
  coffeeBeanId: z.uuid(),
  brewMethod: BrewMethod.optional(),
  grinderModel: z.string().optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

export const SEARCH_SORTS = ["newest", "top_rated", "price_low"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
export const SEARCH_SORT_LABELS: Record<SearchSort, string> = { newest: "Newest", top_rated: "Top rated", price_low: "Lowest price" };
/** Price filter options: "Under £10" etc. */
export const SEARCH_MAX_PRICES = [1000, 1500, 2000] as const;

/** Search and filter coffees. By default only what you can buy right now. */
export const BeanSearchInput = z.object({
  query: z.string().trim().max(120).optional(),
  originCountry: z.string().trim().max(60).optional(),
  process: Process.optional(),
  roastLevel: RoastLevel.optional(),
  decaf: z.boolean().optional(),
  inStockOnly: z.boolean().default(true),
  /** Coffees with an in-stock size at or under this price. */
  maxPricePence: z.number().int().positive().max(100_000).optional(),
  sort: z.enum(SEARCH_SORTS).default("newest"),
  limit: z.number().int().min(1).max(50).default(24),
  offset: z.number().int().min(0).max(10_000).default(0),
});
export type BeanSearchInput = z.input<typeof BeanSearchInput>;

export const ShelfEntryInput = z.object({
  coffeeBeanId: z.uuid(),
  roastDate: z.iso.date().optional(),
  openedDate: z.iso.date().optional(),
});
export type ShelfEntryInput = z.infer<typeof ShelfEntryInput>;

/**
 * What the LLM extracts from a roaster's messy Shopify product description.
 * Every field is nullable: absence of information must be represented as null,
 * never guessed.
 */
export const ExtractedBeanSpecs = z.object({
  isCoffeeBean: z
    .boolean()
    .describe("False for merch, equipment, gift cards, subscriptions without a specific coffee, etc."),
  beanName: z.string().nullable().describe("Name of the coffee without weight/grind, e.g. 'Ethiopia Guji Hambela'"),
  originCountry: z.string().nullable(),
  region: z.string().nullable(),
  producer: z.string().nullable().describe("Farm, washing station, or producer name"),
  process: Process.nullable(),
  roastLevel: RoastLevel.nullable(),
  varietals: z.array(z.string()),
  altitudeMasl: z.number().int().nullable().describe("Single value; use the midpoint if a range is given"),
  decaf: z.boolean(),
  isBlend: z.boolean(),
  tastingNotes: z.array(z.string()).describe("Short flavour tags, Title Case, e.g. 'Bergamot', 'Milk Chocolate'"),
});
export type ExtractedBeanSpecs = z.infer<typeof ExtractedBeanSpecs>;

/** What the bag scanner reads off a photo of a coffee bag. */
export const ScannedBag = z.object({
  roasterName: z.string().nullable(),
  beanName: z.string().nullable(),
  originCountry: z.string().nullable(),
  roastDate: z.string().nullable().describe("ISO date YYYY-MM-DD if a roast date is printed on the bag"),
});
export type ScannedBag = z.infer<typeof ScannedBag>;

/** Blank → null, so clearing a field removes it rather than saving "". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullable();

/** What someone types to confirm deleting their account. */
export const DELETE_ACCOUNT_PHRASE = "delete my account";

/** Your own profile: how you appear next to your reviews and recipes. */
export const UserProfileInput = z.object({
  /** One of their own uploaded photos (kind "avatar"), or null to remove it. */
  avatarUrl: z.url().nullable().optional(),
  displayName: optionalText(60),
  bio: optionalText(160),
  defaultGrinder: optionalText(80),
  defaultBrewMethod: BrewMethod.nullable(),
});
export type UserProfileInput = z.input<typeof UserProfileInput>;

/** A roaster's public profile, edited in the business dashboard. */
export const RoasterProfileInput = z.object({
  roasterId: z.uuid(),
  tagline: optionalText(280),
  bio: optionalText(2000),
  city: optionalText(80),
  establishedYear: z.number().int().min(1800).max(new Date().getFullYear()).nullable(),
  address: optionalText(200),
  websiteUrl: z
    .string()
    .trim()
    .max(300)
    .transform((s) => s || null)
    .pipe(z.url({ protocol: /^https?$/ }).nullable())
    .nullable(),
  /** Must be one of the roaster's own coffee photos (checked by the API). */
  heroImageUrl: z.url().nullable(),
  /** A logo the team uploaded (kind "logo"), or null for none. */
  logoUrl: z.url().nullable().optional(),
});
export type RoasterProfileInput = z.input<typeof RoasterProfileInput>;

/** What can be reported, and why (shown as choices, in this order). */
export const REPORT_TARGETS = ["review", "recipe", "profile", "roaster_review"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export const REPORT_REASONS = ["spam", "offensive", "misleading", "other"] as const;
export const REPORT_REASON_LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  spam: "Spam or advertising",
  offensive: "Offensive or abusive",
  misleading: "False or misleading",
  other: "Something else",
};
export const ReportInput = z.object({
  targetType: z.enum(REPORT_TARGETS),
  /** A review or recipe id, or a profile's username. */
  targetId: z.string().trim().min(1).max(60),
  reason: z.enum(REPORT_REASONS),
  note: z
    .string()
    .trim()
    .max(1000)
    .transform((s) => s || undefined)
    .optional(),
});
export type ReportInput = z.input<typeof ReportInput>;

/** What a photo is for, which decides how it's sized. */
export const UPLOAD_KINDS = ["avatar", "review", "logo"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
/** Largest photo we take, before resizing. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** One brew in someone's journal: what they did, and how it came out. */
export const BrewLogInput = z.object({
  coffeeBeanId: z.uuid(),
  /** The bag on their shelf it came from, if any. */
  shelfEntryId: z.uuid().nullable().optional(),
  /** The recipe they followed, if any. */
  recipeId: z.uuid().nullable().optional(),
  brewMethod: BrewMethod,
  coffeeDoseG: z.number().positive().max(100),
  waterWeightG: z.number().positive().max(5000),
  waterTempC: z.number().min(0).max(100).nullable().optional(),
  grinderModel: z.string().trim().max(80).nullable().optional(),
  grindSetting: z.string().trim().max(40).nullable().optional(),
  totalBrewTimeSeconds: z.number().int().positive().max(60 * 60 * 24).nullable().optional(),
  /** How it tasted, 1–5 stars. */
  rating: z.number().int().min(1).max(5).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  /** When they brewed it (now, unless they're logging one from earlier). Not in the future. */
  brewedAt: z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 60_000, "That's in the future")
    .optional(),
});
export type BrewLogInput = z.input<typeof BrewLogInput>;

/** Reviewing a roaster (Stitch "Rate Roaster"): the overall experience, plus two optional scores. */
export const ROASTER_REVIEW_MAX_BODY = 240;
export const RoasterReviewInput = z.object({
  roasterId: z.uuid(),
  rating: z.number().int().min(1).max(5),
  /** Direct-trade transparency and farm-level detail: 1 opaque … 5 direct. */
  traceability: z.number().int().min(1).max(5).nullable().optional(),
  /** Delivery speed and packaging: 1 poor … 5 exceptional. */
  shipping: z.number().int().min(1).max(5).nullable().optional(),
  body: z
    .string()
    .trim()
    .max(ROASTER_REVIEW_MAX_BODY)
    .transform((s) => s || null)
    .nullable()
    .optional(),
  /** "Signature notes found" across their coffees. */
  notes: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
});
export type RoasterReviewInput = z.input<typeof RoasterReviewInput>;

/** What a notification is about (each has a screen it opens). */
export const NOTIFICATION_KINDS = ["new_coffee", "peak", "order_shipped", "subscription"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
