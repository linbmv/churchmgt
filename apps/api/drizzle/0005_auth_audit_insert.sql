-- Allow auth-flow requests (login / MFA verify, where no access token exists
-- yet) to record auth audit events. The application only inserts events
-- whose actor is the account that just authenticated or attempted MFA /
-- password change; see modules/identity/router.ts.
DROP POLICY audit_events_insert ON public.audit_events;
--> statement-breakpoint
CREATE POLICY audit_events_insert ON public.audit_events FOR INSERT
  WITH CHECK (actor_user_id = app_private.current_user_id() OR app_private.auth_flow());
