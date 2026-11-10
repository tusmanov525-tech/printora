-- 002_security_hardening — fixes for review findings K-01, K-02, K-04, K-05 (ChatGPT review, 2026-11-07).
--
-- K-02: "internal" context is no longer trusted on its own. app_is_internal() now requires that
--       app.user_id belongs to a PRINTORA internal role (checked in the database), or that the
--       statement runs as printora_migrator (table owner: migrations and the test-data seed only).
-- K-01: in the "auth" context users/internal_roles are visible only for the single phone number
--       being authenticated (app.auth_phone) or the already-identified user (app.user_id).
-- K-04/K-05: otp_challenges gets a source column for per-source limits; locking is done in code
--       with pg_advisory_xact_lock (see src/lib/auth/otp.ts).

-- internal_roles: RLS stays enabled for the runtime role, but is not FORCED, so the owner-run
-- SECURITY DEFINER function below can read it without re-entering the policies (no recursion).
-- internal_roles is PRINTORA staff data, not tenant data. The runtime role gets no write access.
alter table internal_roles no force row level security;

create function app_has_internal_role() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from internal_roles where user_id = app_user_id())
$$;
revoke all on function app_has_internal_role() from public;
grant execute on function app_has_internal_role() to printora_app;

create or replace function app_is_internal() returns boolean
  language sql stable as $$
  select (app_zone() = 'internal' and app_has_internal_role())
      or current_user = 'printora_migrator'
$$;

create function app_auth_phone() returns text
  language sql stable as $$ select nullif(current_setting('app.auth_phone', true), '') $$;
grant execute on function app_auth_phone() to printora_app;

-- users (K-01)
drop policy users_select on users;
create policy users_select on users for select using (
  app_is_internal()
  or id = app_user_id()
  or (app_zone() = 'auth' and phone = app_auth_phone())
  or exists (select 1 from memberships m where m.user_id = users.id and m.org_id = app_org_id())
);

-- internal_roles (K-01, K-02): own row, or any row for verified internal staff; no runtime writes.
drop policy internal_roles_select on internal_roles;
drop policy internal_roles_write on internal_roles;
create policy internal_roles_select on internal_roles for select using (
  user_id = app_user_id() or app_has_internal_role()
);
revoke insert, update, delete on internal_roles from printora_app;

-- otp_challenges: request source for per-source rate limits (K-04).
alter table otp_challenges add column source text;
create index otp_source_idx on otp_challenges(source, created_at desc);
