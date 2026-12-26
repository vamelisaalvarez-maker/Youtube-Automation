CREATE TABLE "generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"item_id" uuid,
	"scene" integer,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"request_key" text NOT NULL,
	"request" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"provider_job_id" text,
	"estimate_usd" double precision DEFAULT 0 NOT NULL,
	"actual_usd" double precision,
	"simulated" boolean DEFAULT false NOT NULL,
	"asset_id" uuid,
	"storage_key" text,
	"meta" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visual_references" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "simulated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "plan" jsonb;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "source_item_id" uuid;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "scene" integer;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "spec" jsonb;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "qc" jsonb;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_item_id_content_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_references" ADD CONSTRAINT "visual_references_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_references" ADD CONSTRAINT "visual_references_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "generations_item" ON "generations" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "generations_created" ON "generations" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "generations_open" ON "generations" USING btree ("channel_id","request_key") WHERE status not in ('failed');--> statement-breakpoint
CREATE INDEX "references_channel" ON "visual_references" USING btree ("channel_id");--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_source_item_id_content_items_id_fk" FOREIGN KEY ("source_item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;