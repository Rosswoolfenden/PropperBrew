ALTER TABLE "orders" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "claimed_until" timestamp with time zone;--> statement-breakpoint
-- One owner per roaster. Where two people became owner at the same moment (possible before this),
-- the first to join stays owner and the other becomes staff, so the index can be created.
UPDATE "roaster_members" m SET "role" = 'staff'
WHERE m."role" = 'owner' AND EXISTS (
  SELECT 1 FROM "roaster_members" o
  WHERE o."roaster_id" = m."roaster_id" AND o."role" = 'owner'
    AND (o."created_at", o."user_id") < (m."created_at", m."user_id")
);--> statement-breakpoint
CREATE UNIQUE INDEX "roaster_members_one_owner" ON "roaster_members" USING btree ("roaster_id") WHERE "roaster_members"."role" = 'owner';