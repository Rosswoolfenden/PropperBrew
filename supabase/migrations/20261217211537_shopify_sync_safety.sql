ALTER TABLE "coffee_beans" ADD COLUMN "announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shopify_products" ADD COLUMN "shopify_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
-- Coffees already here were announced when they arrived (or never will be): only new ones are.
UPDATE "coffee_beans" SET "announced_at" = "created_at";
