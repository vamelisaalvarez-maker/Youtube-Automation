ALTER TABLE "channels" ADD COLUMN "ypp_joined" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
-- Saving any setting used to store every default. Drop the old entry numbers so the dated rule applies. Values someone changed stay.
UPDATE "settings" SET "value" = "value" #- '{ypp,fullHours}' WHERE "key" = 'app' AND "value" #>> '{ypp,fullHours}' = '4000';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" #- '{ypp,fullShorts}' WHERE "key" = 'app' AND "value" #>> '{ypp,fullShorts}' = '10000000';
