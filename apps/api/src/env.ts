import { z } from "zod";

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(4000),
    /** How often to retry paid orders that didn't reach the roaster. Shorter in the e2e tests. */
    ORDER_SWEEP_SECONDS: z.coerce.number().positive().default(60),
    PUBLIC_API_URL: z.url(),
    /** The website, where business sign-in and the Shopify connect flow send people back to. */
    PUBLIC_WEB_URL: z.url().default("http://localhost:3000"),
    DATABASE_URL: z.string().min(1),
    TOKEN_ENCRYPTION_KEY: z
      .string()
      .refine((k) => Buffer.from(k, "base64").length === 32, "Must be 32 bytes, base64-encoded"),
    SUPABASE_URL: z.url(),
    /** Legacy HS256 secret. If unset, tokens are verified against the project's JWKS. */
    SUPABASE_JWT_SECRET: z.string().optional(),
    /** For the auth admin API (creating accounts for "Continue with Shopify"). Derived from the JWT secret if unset. */
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    SHOPIFY_API_KEY: z.string().min(1),
    SHOPIFY_API_SECRET: z.string().min(1),
    SHOPIFY_API_VERSION: z.string().default("2026-04"),
    SHOPIFY_SCOPES: z.string().min(1),
    ANTHROPIC_API_KEY: z.string().optional(),
    /**
     * Tests only: send Shopify OAuth and Admin API calls to `${origin}/${shop}` (a fake Shopify)
     * instead of https://${shop}. Refused in production.
     */
    SHOPIFY_ORIGIN_OVERRIDE: z.url().optional(),
    /** In-app checkout (Stripe Connect). Without both, coffees are ordered on the roaster's own Shopify store. */
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    /**
     * Where uploaded photos go: a folder served by the API ("local", for development and the
     * tests), or a public Supabase Storage bucket ("supabase", in production).
     */
    UPLOADS_DRIVER: z.enum(["local", "supabase"]).default("local"),
    UPLOADS_DIR: z.string().default("./uploads"),
    UPLOADS_BUCKET: z.string().default("uploads"),
    /** Expo's push service. Tests point it at e2e/fake-push.ts. */
    EXPO_PUSH_URL: z.url().default("https://exp.host/--/api/v2/push/send"),
    /** Tests only: talk to a fake Stripe at this origin (e2e/fake-stripe.ts). Refused in production. */
    STRIPE_API_BASE: z.url().optional(),
  })
  .refine((e) => !(e.NODE_ENV === "production" && e.SHOPIFY_ORIGIN_OVERRIDE), {
    message: "SHOPIFY_ORIGIN_OVERRIDE is for tests and can't be used in production",
    path: ["SHOPIFY_ORIGIN_OVERRIDE"],
  })
  .refine((e) => !(e.NODE_ENV === "production" && e.STRIPE_API_BASE), {
    message: "STRIPE_API_BASE is for tests and can't be used in production",
    path: ["STRIPE_API_BASE"],
  })
  .refine((e) => !e.STRIPE_SECRET_KEY === !e.STRIPE_WEBHOOK_SECRET, {
    message: "Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET together",
    path: ["STRIPE_WEBHOOK_SECRET"],
  });

export type Env = z.infer<typeof Env>;

export const env: Env = (() => {
  const parsed = Env.safeParse({
    ...process.env,
    // `shopify app dev` injects these names; prefer explicit config when present.
    PUBLIC_API_URL: process.env.PUBLIC_API_URL ?? process.env.HOST ?? process.env.APP_URL,
    SHOPIFY_SCOPES: process.env.SHOPIFY_SCOPES ?? process.env.SCOPES,
  });
  if (!parsed.success) {
    console.error("Invalid environment:", z.prettifyError(parsed.error));
    process.exit(1);
  }
  return parsed.data;
})();
