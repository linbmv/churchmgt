CREATE TABLE "notification_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"channel" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"error_msg" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_log_channel_check" CHECK ("notification_log"."channel" in ('email','stub')),
	CONSTRAINT "notification_log_status_check" CHECK ("notification_log"."status" in ('pending','sent','failed'))
);
--> statement-breakpoint
CREATE TABLE "notification_prefs" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"schedule_reminder_days" integer DEFAULT 2 NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "prayer_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid,
	"title" text NOT NULL,
	"content" text,
	"visibility" text DEFAULT 'workers' NOT NULL,
	"is_answered" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prayer_items_visibility_check" CHECK ("prayer_items"."visibility" in ('all','group','workers'))
);
--> statement-breakpoint
CREATE TABLE "prayer_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prayer_id" uuid NOT NULL,
	"author_id" uuid,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date" date NOT NULL,
	"service_type" text NOT NULL,
	"position" text NOT NULL,
	"person_id" uuid,
	"assigned_by" uuid,
	"status" text DEFAULT 'pending',
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_schedules_service_type_check" CHECK ("service_schedules"."service_type" in ('sunday_morning','friday_prayer','special')),
	CONSTRAINT "service_schedules_status_check" CHECK ("service_schedules"."status" in ('pending','confirmed','swapped'))
);
--> statement-breakpoint
CREATE TABLE "swap_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"schedule_id" uuid NOT NULL,
	"requester_id" uuid NOT NULL,
	"target_id" uuid,
	"reason" text,
	"status" text DEFAULT 'pending',
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "swap_requests_status_check" CHECK ("swap_requests"."status" in ('pending','approved','rejected'))
);
--> statement-breakpoint
ALTER TABLE "user_accounts" ADD COLUMN "totp_secret" text;--> statement-breakpoint
ALTER TABLE "user_accounts" ADD COLUMN "mfa_enforced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "followup_stage" text DEFAULT 'new_contact';--> statement-breakpoint
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_user_id_user_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_prefs" ADD CONSTRAINT "notification_prefs_user_id_user_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_items" ADD CONSTRAINT "prayer_items_author_id_user_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_updates" ADD CONSTRAINT "prayer_updates_prayer_id_prayer_items_id_fk" FOREIGN KEY ("prayer_id") REFERENCES "public"."prayer_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_updates" ADD CONSTRAINT "prayer_updates_author_id_user_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_schedules" ADD CONSTRAINT "service_schedules_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_schedules" ADD CONSTRAINT "service_schedules_assigned_by_user_accounts_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."user_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swap_requests" ADD CONSTRAINT "swap_requests_schedule_id_service_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."service_schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swap_requests" ADD CONSTRAINT "swap_requests_requester_id_user_accounts_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."user_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swap_requests" ADD CONSTRAINT "swap_requests_target_id_user_accounts_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."user_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_log_user_id_idx" ON "notification_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_log_status_idx" ON "notification_log" USING btree ("status");--> statement-breakpoint
CREATE INDEX "prayer_items_author_id_idx" ON "prayer_items" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "prayer_items_visibility_idx" ON "prayer_items" USING btree ("visibility");--> statement-breakpoint
CREATE INDEX "prayer_updates_prayer_id_idx" ON "prayer_updates" USING btree ("prayer_id");--> statement-breakpoint
CREATE INDEX "service_schedules_date_idx" ON "service_schedules" USING btree ("date");--> statement-breakpoint
CREATE INDEX "service_schedules_person_id_idx" ON "service_schedules" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_schedules_date_type_position_uniq" ON "service_schedules" USING btree ("date","service_type","position");--> statement-breakpoint
CREATE INDEX "swap_requests_schedule_id_idx" ON "swap_requests" USING btree ("schedule_id");--> statement-breakpoint
CREATE INDEX "swap_requests_requester_id_idx" ON "swap_requests" USING btree ("requester_id");--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_followup_stage_check" CHECK ("people"."followup_stage" in ('new_contact','contacted','attending','baptized','member','inactive'));