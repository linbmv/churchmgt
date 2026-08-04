CREATE TABLE "household_members" (
	"household_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "household_members_household_id_person_id_pk" PRIMARY KEY("household_id","person_id"),
	CONSTRAINT "household_members_role_check" CHECK ("household_members"."role" in ('head', 'spouse', 'child', 'elder'))
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"address" text
);
--> statement-breakpoint
CREATE TABLE "person_relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" uuid NOT NULL,
	"related_id" uuid NOT NULL,
	"type" text NOT NULL,
	CONSTRAINT "person_relationships_subject_related_type_unique" UNIQUE("subject_id","related_id","type"),
	CONSTRAINT "person_relationships_distinct_people_check" CHECK ("person_relationships"."subject_id" <> "person_relationships"."related_id"),
	CONSTRAINT "person_relationships_type_check" CHECK ("person_relationships"."type" in ('spouse', 'parent', 'child', 'sibling'))
);
--> statement-breakpoint
CREATE TABLE "attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"status" text NOT NULL,
	"method" text NOT NULL,
	"checked_in_at" timestamp with time zone,
	"recorded_by" uuid NOT NULL,
	"on_behalf_of" uuid,
	"idempotency_key" text NOT NULL,
	CONSTRAINT "attendance_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "attendance_meeting_id_person_id_unique" UNIQUE("meeting_id","person_id"),
	CONSTRAINT "attendance_status_check" CHECK ("attendance"."status" in ('present', 'absent', 'leave')),
	CONSTRAINT "attendance_method_check" CHECK ("attendance"."method" in ('qr', 'roll_call', 'self', 'proxy', 'quick_reg'))
);
--> statement-breakpoint
CREATE TABLE "meeting_roster" (
	"meeting_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "meeting_roster_meeting_id_person_id_pk" PRIMARY KEY("meeting_id","person_id"),
	CONSTRAINT "meeting_roster_source_check" CHECK ("meeting_roster"."source" in ('group', 'invited', 'walk_in'))
);
--> statement-breakpoint
CREATE TABLE "meeting_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"meeting_type" text NOT NULL,
	"recurrence" jsonb NOT NULL,
	"location" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "meeting_series_meeting_type_check" CHECK ("meeting_series"."meeting_type" in ('sunday', 'prayer', 'small_group', 'gospel', 'special'))
);
--> statement-breakpoint
CREATE TABLE "meeting_target_groups" (
	"series_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	CONSTRAINT "meeting_target_groups_series_id_group_id_pk" PRIMARY KEY("series_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "meetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"series_id" uuid,
	"meeting_type" text NOT NULL,
	"title" text NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"location" text,
	"speaker" text,
	"scripture" text,
	"theme" text,
	"roster_mode" text NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	CONSTRAINT "meetings_meeting_type_check" CHECK ("meetings"."meeting_type" in ('sunday', 'prayer', 'small_group', 'gospel', 'special')),
	CONSTRAINT "meetings_roster_mode_check" CHECK ("meetings"."roster_mode" in ('all', 'groups', 'invite_list', 'open')),
	CONSTRAINT "meetings_status_check" CHECK ("meetings"."status" in ('planned', 'ongoing', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "resource_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resource_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"label" text,
	"broken_reported_at" timestamp with time zone,
	CONSTRAINT "resource_links_kind_check" CHECK ("resource_links"."kind" in ('transcript', 'audio', 'video', 'ebook'))
);
--> statement-breakpoint
CREATE TABLE "resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"resource_type" text NOT NULL,
	"speaker_author" text,
	"resource_date" date,
	"scripture" text,
	"summary" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"visibility" text DEFAULT 'all' NOT NULL,
	"meeting_id" uuid,
	CONSTRAINT "resources_resource_type_check" CHECK ("resources"."resource_type" in ('sermon', 'book', 'training', 'hymn')),
	CONSTRAINT "resources_visibility_check" CHECK ("resources"."visibility" in ('all', 'workers'))
);
--> statement-breakpoint
CREATE TABLE "visit_subjects" (
	"visit_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	CONSTRAINT "visit_subjects_visit_id_person_id_pk" PRIMARY KEY("visit_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "visit_workers" (
	"visit_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "visit_workers_visit_id_user_id_pk" PRIMARY KEY("visit_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" date NOT NULL,
	"summary" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"follow_up_note" text,
	"follow_up_at" date,
	"created_by" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_relationships" ADD CONSTRAINT "person_relationships_subject_id_people_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_relationships" ADD CONSTRAINT "person_relationships_related_id_people_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_recorded_by_user_accounts_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_on_behalf_of_people_id_fk" FOREIGN KEY ("on_behalf_of") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_roster" ADD CONSTRAINT "meeting_roster_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_roster" ADD CONSTRAINT "meeting_roster_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_target_groups" ADD CONSTRAINT "meeting_target_groups_series_id_meeting_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."meeting_series"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_target_groups" ADD CONSTRAINT "meeting_target_groups_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_series_id_meeting_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."meeting_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_links" ADD CONSTRAINT "resource_links_resource_id_resources_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."resources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_subjects" ADD CONSTRAINT "visit_subjects_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_subjects" ADD CONSTRAINT "visit_subjects_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_workers" ADD CONSTRAINT "visit_workers_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_workers" ADD CONSTRAINT "visit_workers_user_id_user_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_created_by_user_accounts_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_members_person_id_idx" ON "household_members" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "person_relationships_related_id_idx" ON "person_relationships" USING btree ("related_id");--> statement-breakpoint
CREATE INDEX "attendance_person_id_idx" ON "attendance" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "attendance_recorded_by_idx" ON "attendance" USING btree ("recorded_by");--> statement-breakpoint
CREATE INDEX "meeting_roster_person_id_idx" ON "meeting_roster" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "meeting_target_groups_group_id_idx" ON "meeting_target_groups" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "meetings_series_id_idx" ON "meetings" USING btree ("series_id");--> statement-breakpoint
CREATE INDEX "meetings_scheduled_at_idx" ON "meetings" USING btree ("scheduled_at");--> statement-breakpoint
CREATE INDEX "resource_links_resource_id_idx" ON "resource_links" USING btree ("resource_id");--> statement-breakpoint
CREATE INDEX "resources_resource_date_idx" ON "resources" USING btree ("resource_date");--> statement-breakpoint
CREATE INDEX "resources_meeting_id_idx" ON "resources" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "visit_subjects_person_id_idx" ON "visit_subjects" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "visit_workers_user_id_idx" ON "visit_workers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "visits_occurred_at_idx" ON "visits" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "visits_follow_up_at_idx" ON "visits" USING btree ("follow_up_at");--> statement-breakpoint
CREATE INDEX "visits_created_by_idx" ON "visits" USING btree ("created_by");