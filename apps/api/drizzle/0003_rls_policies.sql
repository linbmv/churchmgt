-- Custom SQL migration file, put your code below! --
-- M7 security boundary. This deployment is single-church (the schema has no
-- church_id column), so scope is enforced by role assignments and group
-- membership. Every API request runs in a transaction with app.* settings.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pacams_app') THEN
    CREATE ROLE pacams_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE pacams_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT pacams_app TO %I', current_user);
END
$$;

GRANT USAGE ON SCHEMA public TO pacams_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pacams_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pacams_app;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO pacams_app;

CREATE OR REPLACE FUNCTION app_private.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.current_person_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.person_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_private.auth_flow()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.auth_flow', true), '')::boolean, false)
$$;

CREATE OR REPLACE FUNCTION app_private.has_role(required_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.current_user_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.role_assignments assignment
      WHERE assignment.user_id = app_private.current_user_id()
        AND assignment.role = ANY(required_roles)
        AND (assignment.valid_from IS NULL OR assignment.valid_from <= current_date)
        AND (assignment.valid_to IS NULL OR assignment.valid_to >= current_date)
    )
$$;

CREATE OR REPLACE FUNCTION app_private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app_private.has_role(ARRAY['super_admin', 'admin'])
$$;

CREATE OR REPLACE FUNCTION app_private.is_worker()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app_private.has_role(ARRAY['super_admin', 'admin', 'group_leader'])
$$;

CREATE OR REPLACE FUNCTION app_private.has_group_scope(target_group uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.role_assignments assignment
      WHERE assignment.user_id = app_private.current_user_id()
        AND assignment.role = 'group_leader'
        AND assignment.scope_type = 'group'
        AND assignment.scope_id = target_group
        AND (assignment.valid_from IS NULL OR assignment.valid_from <= current_date)
        AND (assignment.valid_to IS NULL OR assignment.valid_to >= current_date)
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_person(target_person uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR target_person = app_private.current_person_id()
    OR (
      app_private.has_role(ARRAY['group_leader'])
      AND EXISTS (
        SELECT 1
        FROM public.group_memberships membership
        WHERE membership.person_id = target_person
          AND app_private.has_group_scope(membership.group_id)
      )
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_manage_person(target_person uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR (
      app_private.has_role(ARRAY['group_leader'])
      AND EXISTS (
        SELECT 1
        FROM public.group_memberships membership
        WHERE membership.person_id = target_person
          AND app_private.has_group_scope(membership.group_id)
      )
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_household(target_household uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.household_members member
      WHERE member.household_id = target_household
        AND app_private.can_access_person(member.person_id)
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_visit(target_visit uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.visits visit
      WHERE visit.id = target_visit
        AND visit.created_by = app_private.current_user_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.visit_workers worker
      WHERE worker.visit_id = target_visit
        AND worker.user_id = app_private.current_user_id()
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_read_prayer(target_prayer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.prayer_items prayer
      WHERE prayer.id = target_prayer
        AND (
          prayer.author_id = app_private.current_user_id()
          OR prayer.visibility = 'all'
          OR (prayer.visibility = 'workers' AND app_private.is_worker())
          OR (
            prayer.visibility = 'group'
            AND EXISTS (
              SELECT 1
              FROM public.user_accounts author_account
              JOIN public.group_memberships author_membership
                ON author_membership.person_id = author_account.person_id
              JOIN public.group_memberships viewer_membership
                ON viewer_membership.group_id = author_membership.group_id
              WHERE author_account.id = prayer.author_id
                AND viewer_membership.person_id = app_private.current_person_id()
            )
          )
        )
    )
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_schedule(target_person uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT target_person IS NULL
    AND app_private.is_worker()
    OR (target_person IS NOT NULL AND app_private.can_access_person(target_person))
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_swap(target_schedule uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.service_schedules schedule
      WHERE schedule.id = target_schedule
        AND app_private.can_access_schedule(schedule.person_id)
    )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO pacams_app;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'audit_events', 'groups', 'group_memberships', 'user_accounts', 'role_assignments',
    'people', 'person_private', 'person_phones', 'pastoral_profiles',
    'households', 'household_members', 'person_relationships',
    'meeting_series', 'meeting_target_groups', 'meetings', 'meeting_roster', 'attendance',
    'resources', 'resource_links', 'visits', 'visit_subjects', 'visit_workers',
    'notification_log', 'notification_prefs', 'prayer_items', 'prayer_updates',
    'service_schedules', 'swap_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END
$$;

-- Identity and account bootstrap operations are limited to /auth handlers.
CREATE POLICY user_accounts_select ON public.user_accounts FOR SELECT
  USING (app_private.auth_flow() OR app_private.is_admin() OR id = app_private.current_user_id());
CREATE POLICY user_accounts_insert ON public.user_accounts FOR INSERT
  WITH CHECK (app_private.auth_flow() OR app_private.is_admin());
CREATE POLICY user_accounts_update ON public.user_accounts FOR UPDATE
  USING (app_private.auth_flow() OR app_private.is_admin() OR id = app_private.current_user_id())
  WITH CHECK (app_private.auth_flow() OR app_private.is_admin() OR id = app_private.current_user_id());
CREATE POLICY user_accounts_delete ON public.user_accounts FOR DELETE
  USING (app_private.is_admin());

CREATE POLICY role_assignments_select ON public.role_assignments FOR SELECT
  USING (app_private.auth_flow() OR app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY role_assignments_insert ON public.role_assignments FOR INSERT
  WITH CHECK (app_private.is_admin());
CREATE POLICY role_assignments_update ON public.role_assignments FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY role_assignments_delete ON public.role_assignments FOR DELETE
  USING (app_private.is_admin());

CREATE POLICY people_select ON public.people FOR SELECT
  USING (
    app_private.auth_flow()
    OR app_private.is_admin()
    OR app_private.has_role(ARRAY['group_leader'])
    OR id = app_private.current_person_id()
  );
CREATE POLICY people_insert ON public.people FOR INSERT
  WITH CHECK (app_private.is_admin() OR app_private.has_role(ARRAY['group_leader']));
CREATE POLICY people_update ON public.people FOR UPDATE
  USING (app_private.can_manage_person(id)) WITH CHECK (app_private.can_manage_person(id));
CREATE POLICY people_delete ON public.people FOR DELETE
  USING (app_private.is_admin());

CREATE POLICY person_private_select ON public.person_private FOR SELECT
  USING (app_private.can_access_person(person_id));
CREATE POLICY person_private_insert ON public.person_private FOR INSERT
  WITH CHECK (app_private.can_manage_person(person_id));
CREATE POLICY person_private_update ON public.person_private FOR UPDATE
  USING (app_private.can_manage_person(person_id)) WITH CHECK (app_private.can_manage_person(person_id));
CREATE POLICY person_private_delete ON public.person_private FOR DELETE
  USING (app_private.is_admin() OR app_private.has_role(ARRAY['group_leader']));

CREATE POLICY person_phones_select ON public.person_phones FOR SELECT
  USING (app_private.can_access_person(person_id));
CREATE POLICY person_phones_insert ON public.person_phones FOR INSERT
  WITH CHECK (app_private.can_manage_person(person_id));
CREATE POLICY person_phones_update ON public.person_phones FOR UPDATE
  USING (app_private.can_manage_person(person_id)) WITH CHECK (app_private.can_manage_person(person_id));
CREATE POLICY person_phones_delete ON public.person_phones FOR DELETE
  USING (app_private.is_admin() OR app_private.has_role(ARRAY['group_leader']));

CREATE POLICY pastoral_profiles_select ON public.pastoral_profiles FOR SELECT
  USING (app_private.is_admin() OR app_private.has_role(ARRAY['group_leader']) AND app_private.can_access_person(person_id));
CREATE POLICY pastoral_profiles_insert ON public.pastoral_profiles FOR INSERT
  WITH CHECK (app_private.is_admin() OR app_private.can_manage_person(person_id));
CREATE POLICY pastoral_profiles_update ON public.pastoral_profiles FOR UPDATE
  USING (app_private.is_admin() OR app_private.can_manage_person(person_id))
  WITH CHECK (app_private.is_admin() OR app_private.can_manage_person(person_id));
CREATE POLICY pastoral_profiles_delete ON public.pastoral_profiles
  FOR DELETE USING (app_private.is_admin());

CREATE POLICY groups_select ON public.groups FOR SELECT
  USING (app_private.current_user_id() IS NOT NULL);
CREATE POLICY groups_insert ON public.groups FOR INSERT
  WITH CHECK (app_private.is_admin());
CREATE POLICY groups_update ON public.groups FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY groups_delete ON public.groups FOR DELETE
  USING (app_private.is_admin());

CREATE POLICY group_memberships_select ON public.group_memberships FOR SELECT
  USING (
    app_private.is_admin()
    OR app_private.can_access_person(person_id)
    OR app_private.has_group_scope(group_id)
  );
CREATE POLICY group_memberships_insert ON public.group_memberships FOR INSERT
  WITH CHECK (app_private.is_admin() OR app_private.has_group_scope(group_id));
CREATE POLICY group_memberships_update ON public.group_memberships FOR UPDATE
  USING (app_private.is_admin() OR app_private.has_group_scope(group_id))
  WITH CHECK (app_private.is_admin() OR app_private.has_group_scope(group_id));
CREATE POLICY group_memberships_delete ON public.group_memberships FOR DELETE
  USING (app_private.is_admin() OR app_private.has_group_scope(group_id));

CREATE POLICY audit_events_select ON public.audit_events FOR SELECT
  USING (app_private.is_admin());
CREATE POLICY audit_events_insert ON public.audit_events FOR INSERT
  WITH CHECK (actor_user_id = app_private.current_user_id());

CREATE POLICY households_select ON public.households FOR SELECT
  USING (app_private.can_access_household(id));
CREATE POLICY households_insert ON public.households FOR INSERT
  WITH CHECK (app_private.is_admin());
CREATE POLICY households_update ON public.households FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY households_delete ON public.households FOR DELETE
  USING (app_private.is_admin());
CREATE POLICY household_members_select ON public.household_members FOR SELECT
  USING (app_private.can_access_household(household_id));
CREATE POLICY household_members_insert ON public.household_members FOR INSERT
  WITH CHECK (app_private.is_admin());
CREATE POLICY household_members_update ON public.household_members FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY household_members_delete ON public.household_members FOR DELETE
  USING (app_private.is_admin());
CREATE POLICY person_relationships_select ON public.person_relationships FOR SELECT
  USING (app_private.can_access_person(subject_id) OR app_private.can_access_person(related_id));
CREATE POLICY person_relationships_insert ON public.person_relationships FOR INSERT
  WITH CHECK (app_private.is_admin());
CREATE POLICY person_relationships_update ON public.person_relationships FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY person_relationships_delete ON public.person_relationships FOR DELETE
  USING (app_private.is_admin());

CREATE POLICY meeting_series_select ON public.meeting_series FOR SELECT
  USING (app_private.current_user_id() IS NOT NULL);
CREATE POLICY meeting_series_write ON public.meeting_series FOR ALL
  USING (app_private.is_worker()) WITH CHECK (app_private.is_worker());
CREATE POLICY meeting_target_groups_select ON public.meeting_target_groups FOR SELECT
  USING (app_private.current_user_id() IS NOT NULL);
CREATE POLICY meeting_target_groups_write ON public.meeting_target_groups FOR ALL
  USING (app_private.is_worker()) WITH CHECK (app_private.is_worker());
CREATE POLICY meetings_select ON public.meetings FOR SELECT
  USING (app_private.current_user_id() IS NOT NULL);
CREATE POLICY meetings_write ON public.meetings FOR ALL
  USING (app_private.is_worker()) WITH CHECK (app_private.is_worker());
CREATE POLICY meeting_roster_select ON public.meeting_roster FOR SELECT
  USING (app_private.can_access_person(person_id));
CREATE POLICY meeting_roster_write ON public.meeting_roster FOR ALL
  USING (app_private.is_worker()) WITH CHECK (app_private.is_worker());
CREATE POLICY attendance_select ON public.attendance FOR SELECT
  USING (app_private.can_access_person(person_id));
CREATE POLICY attendance_insert ON public.attendance FOR INSERT
  WITH CHECK (
    (person_id = app_private.current_person_id() AND recorded_by = app_private.current_user_id())
    OR app_private.is_worker()
  );
CREATE POLICY attendance_update ON public.attendance FOR UPDATE
  USING (app_private.is_worker()) WITH CHECK (app_private.is_worker());
CREATE POLICY attendance_delete ON public.attendance FOR DELETE
  USING (app_private.is_worker());

CREATE POLICY resources_select ON public.resources FOR SELECT
  USING (app_private.current_user_id() IS NOT NULL AND (visibility = 'all' OR app_private.is_worker()));
CREATE POLICY resources_write ON public.resources FOR ALL
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());
CREATE POLICY resource_links_select ON public.resource_links FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.resources resource
      WHERE resource.id = resource_id
        AND (resource.visibility = 'all' OR app_private.is_worker())
    )
  );
CREATE POLICY resource_links_write ON public.resource_links FOR ALL
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());

CREATE POLICY visits_select ON public.visits FOR SELECT
  USING (app_private.can_access_visit(id));
CREATE POLICY visits_insert ON public.visits FOR INSERT
  WITH CHECK (created_by = app_private.current_user_id());
CREATE POLICY visits_update ON public.visits FOR UPDATE
  USING (app_private.can_access_visit(id) AND (created_by = app_private.current_user_id() OR app_private.is_admin()))
  WITH CHECK (created_by = app_private.current_user_id() OR app_private.is_admin());
CREATE POLICY visits_delete ON public.visits FOR DELETE
  USING (created_by = app_private.current_user_id() OR app_private.is_admin());
CREATE POLICY visit_subjects_select ON public.visit_subjects FOR SELECT
  USING (app_private.can_access_visit(visit_id));
CREATE POLICY visit_subjects_write ON public.visit_subjects FOR ALL
  USING (EXISTS (SELECT 1 FROM public.visits visit WHERE visit.id = visit_id AND (visit.created_by = app_private.current_user_id() OR app_private.is_admin())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.visits visit WHERE visit.id = visit_id AND (visit.created_by = app_private.current_user_id() OR app_private.is_admin())));
CREATE POLICY visit_workers_select ON public.visit_workers FOR SELECT
  USING (app_private.can_access_visit(visit_id));
CREATE POLICY visit_workers_write ON public.visit_workers FOR ALL
  USING (EXISTS (SELECT 1 FROM public.visits visit WHERE visit.id = visit_id AND (visit.created_by = app_private.current_user_id() OR app_private.is_admin())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.visits visit WHERE visit.id = visit_id AND (visit.created_by = app_private.current_user_id() OR app_private.is_admin())));

CREATE POLICY notification_prefs_select ON public.notification_prefs FOR SELECT
  USING (app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY notification_prefs_insert ON public.notification_prefs FOR INSERT
  WITH CHECK (app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY notification_prefs_update ON public.notification_prefs FOR UPDATE
  USING (app_private.is_admin() OR user_id = app_private.current_user_id())
  WITH CHECK (app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY notification_prefs_delete ON public.notification_prefs FOR DELETE
  USING (app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY notification_log_select ON public.notification_log FOR SELECT
  USING (app_private.is_admin() OR user_id = app_private.current_user_id());
CREATE POLICY notification_log_insert ON public.notification_log FOR INSERT
  WITH CHECK (app_private.is_worker() OR user_id = app_private.current_user_id());
CREATE POLICY notification_log_update ON public.notification_log FOR UPDATE
  USING (app_private.is_admin()) WITH CHECK (app_private.is_admin());

CREATE POLICY prayer_items_select ON public.prayer_items FOR SELECT
  USING (app_private.can_read_prayer(id));
CREATE POLICY prayer_items_insert ON public.prayer_items FOR INSERT
  WITH CHECK (author_id = app_private.current_user_id());
CREATE POLICY prayer_items_update ON public.prayer_items FOR UPDATE
  USING (author_id = app_private.current_user_id() OR app_private.is_admin())
  WITH CHECK (author_id = app_private.current_user_id() OR app_private.is_admin());
CREATE POLICY prayer_items_delete ON public.prayer_items FOR DELETE
  USING (author_id = app_private.current_user_id() OR app_private.is_admin());
CREATE POLICY prayer_updates_select ON public.prayer_updates FOR SELECT
  USING (app_private.can_read_prayer(prayer_id));
CREATE POLICY prayer_updates_insert ON public.prayer_updates FOR INSERT
  WITH CHECK (author_id = app_private.current_user_id() AND app_private.can_read_prayer(prayer_id));
CREATE POLICY prayer_updates_update ON public.prayer_updates FOR UPDATE
  USING (author_id = app_private.current_user_id() OR app_private.is_admin())
  WITH CHECK (author_id = app_private.current_user_id() OR app_private.is_admin());
CREATE POLICY prayer_updates_delete ON public.prayer_updates FOR DELETE
  USING (author_id = app_private.current_user_id() OR app_private.is_admin());

CREATE POLICY service_schedules_select ON public.service_schedules FOR SELECT
  USING (app_private.can_access_schedule(person_id));
CREATE POLICY service_schedules_insert ON public.service_schedules FOR INSERT
  WITH CHECK (app_private.is_worker() AND (person_id IS NULL OR app_private.can_manage_person(person_id)));
CREATE POLICY service_schedules_update ON public.service_schedules FOR UPDATE
  USING (app_private.is_worker() AND (person_id IS NULL OR app_private.can_manage_person(person_id)))
  WITH CHECK (app_private.is_worker() AND (person_id IS NULL OR app_private.can_manage_person(person_id)));
CREATE POLICY service_schedules_delete ON public.service_schedules FOR DELETE
  USING (app_private.is_worker() AND (person_id IS NULL OR app_private.can_manage_person(person_id)));
CREATE POLICY swap_requests_select ON public.swap_requests FOR SELECT
  USING (
    app_private.is_admin()
    OR requester_id = app_private.current_user_id()
    OR target_id = app_private.current_user_id()
    OR app_private.can_access_swap(schedule_id)
  );
CREATE POLICY swap_requests_insert ON public.swap_requests FOR INSERT
  WITH CHECK (requester_id = app_private.current_user_id() AND app_private.can_access_swap(schedule_id));
CREATE POLICY swap_requests_update ON public.swap_requests FOR UPDATE
  USING (app_private.is_admin() OR requester_id = app_private.current_user_id() OR target_id = app_private.current_user_id())
  WITH CHECK (app_private.is_admin() OR requester_id = app_private.current_user_id() OR target_id = app_private.current_user_id());
CREATE POLICY swap_requests_delete ON public.swap_requests FOR DELETE
  USING (app_private.is_admin() OR requester_id = app_private.current_user_id());
