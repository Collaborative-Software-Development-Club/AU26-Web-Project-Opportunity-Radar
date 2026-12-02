ALTER TABLE "applied_opportunities" ADD COLUMN "status" varchar(20) DEFAULT 'applied' NOT NULL;--> statement-breakpoint
ALTER TABLE "applied_opportunities" ADD COLUMN "status_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "applied_opportunities" SET "status_changed_at" = "applied_at";
