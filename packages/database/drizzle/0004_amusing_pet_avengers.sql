ALTER TABLE "opportunities" ADD COLUMN "dedupe_key" varchar(64);--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "duplicate_of_id" uuid;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "dedupe_exempt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_duplicate_of_id_opportunities_id_fk" FOREIGN KEY ("duplicate_of_id") REFERENCES "public"."opportunities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opportunities_dedupe_key_idx" ON "opportunities" USING btree ("dedupe_key") WHERE "opportunities"."dedupe_key" IS NOT NULL;