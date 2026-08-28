CREATE TYPE "public"."profile_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."service_types" AS ENUM('ELECTRICITY_METER');--> statement-breakpoint
CREATE TYPE "public"."user_roles" AS ENUM('USER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('ACTIVE', 'CLOSED', 'BANNED');--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_account_id" varchar(15) NOT NULL,
	"service_type" "service_types" NOT NULL,
	"identifier" varchar(255) NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"created_by" varchar(255) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"account_id" varchar(15) PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "user_roles" DEFAULT 'USER' NOT NULL,
	"status" "profile_status" DEFAULT 'PENDING' NOT NULL,
	"verified_by" varchar(255),
	"verified_at" timestamp,
	"address" jsonb NOT NULL,
	"submitted_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"password" text NOT NULL,
	"status" "user_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "users_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_profile_account_id_user_profiles_account_id_fk" FOREIGN KEY ("profile_account_id") REFERENCES "public"."user_profiles"("account_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_profile_idx" ON "services" USING btree ("profile_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_identifier_unique_idx" ON "services" USING btree ("service_type","identifier");--> statement-breakpoint
CREATE INDEX "profile_user_idx" ON "user_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_phone_idx" ON "users" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "user_email_idx" ON "users" USING btree ("email");