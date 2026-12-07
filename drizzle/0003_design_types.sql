ALTER TABLE "items" ADD COLUMN "design_type" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "classification" jsonb;--> statement-breakpoint
CREATE INDEX "items_design_type_idx" ON "items" USING btree ("design_type");