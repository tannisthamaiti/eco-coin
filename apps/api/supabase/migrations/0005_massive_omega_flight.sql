CREATE TABLE "activity_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_type_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"creation_schema" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"verification_schema" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" DROP CONSTRAINT "events_activity_type_id_activity_types_id_fk";
--> statement-breakpoint
DROP INDEX "activity_types_identifier_idx";--> statement-breakpoint
DROP INDEX "events_type_idx";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "activity_version_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_versions" ADD CONSTRAINT "activity_versions_activity_type_id_activity_types_id_fk" FOREIGN KEY ("activity_type_id") REFERENCES "public"."activity_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_versions_type_version_idx" ON "activity_versions" USING btree ("activity_type_id","version");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_activity_version_id_activity_versions_id_fk" FOREIGN KEY ("activity_version_id") REFERENCES "public"."activity_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_version_idx" ON "events" USING btree ("activity_version_id");--> statement-breakpoint
ALTER TABLE "activity_types" DROP COLUMN "version";--> statement-breakpoint
ALTER TABLE "activity_types" DROP COLUMN "creation_schema";--> statement-breakpoint
ALTER TABLE "activity_types" DROP COLUMN "verification_schema";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "activity_type_id";--> statement-breakpoint
ALTER TABLE "activity_types" ADD CONSTRAINT "activity_types_type_identifier_unique" UNIQUE("type_identifier");