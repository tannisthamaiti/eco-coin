ALTER TABLE "activity_versions" ALTER COLUMN "version" SET DATA TYPE varchar(10);--> statement-breakpoint
ALTER TABLE "activity_versions" ALTER COLUMN "version" SET DEFAULT '0.1';--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "participation_schema" jsonb DEFAULT '{}'::jsonb NOT NULL;