-- 018_staff_positions — several staff members, each with a position (lavozim) and its rights (PO decision 14.11.2026).
-- PO: «owner — barcha ishni nazorat qiladi... U barchani ishga oladi. Rahbar — hamma ishni shu qiladi. Owner uni
-- almashtira oladi. Ishlab chiqarish bo'limi boshlig'i — bosmaxonaga javobgar. Ishchi xodim — bosma bilan
-- shug'ullanadi... Owner o'z profilidan barcha lavozimlarni qo'sha olsin. Yangi lavozim qo'shish tugmasi ham bo'lsin...
-- Barcha lavozimlarga ... nimani ko'ra olishi yoki yo'qligini owner dasturda belgilasin.»
--   * staff_positions: a position = a name + a list of rights; the Owner position is fixed (everything, and the
--     only one that manages staff and positions) and can be neither changed nor deleted;
--   * every staff member (internal_roles row) has exactly one position;
--   * only an Owner adds, moves or removes staff and edits positions — through the functions below, which check the
--     caller themselves (the runtime role still has no direct write access to internal_roles, as since 002);
--   * the last Owner can never be removed or demoted.
-- This replaces K-24 (rights fixed in code for two roles) by rights the Owner sets per position.
-- Existing staff keep working: PLATFORM_OWNER → position Owner, PRINTORA_ADMIN → position Rahbar.

create table staff_positions (
  id           uuid primary key default gen_random_uuid(),
  code         text unique check (code in ('OWNER', 'MANAGER')),   -- the two built-in positions; others have none
  name         text not null check (length(btrim(name)) between 2 and 60),
  permissions  text[] not null default '{}' check (permissions <@ array[
    'dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'books.view', 'books.manage',
    'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage',
    'messages.manage']),
  is_owner     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index staff_positions_name_uniq on staff_positions(lower(btrim(name)));
create unique index staff_positions_one_owner_position on staff_positions(is_owner) where is_owner;

alter table staff_positions enable row level security;
alter table staff_positions force row level security;
-- names and right lists are not sensitive; read by staff pages and while loading a session
create policy staff_positions_select on staff_positions for select using (app_zone() in ('internal', 'auth') or current_user = 'printora_migrator');
create policy staff_positions_write on staff_positions for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on staff_positions to printora_app;

insert into staff_positions(code, name, is_owner, permissions) values
  ('OWNER', 'Owner', true, '{}'),  -- the Owner has every right by definition; the list is not used
  ('MANAGER', 'Rahbar', false, array['dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'books.view', 'books.manage',
     'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage', 'messages.manage']),
  (null, 'Ishlab chiqarish bo‘limi boshlig‘i', false, array['production.view', 'production.manage', 'orders.view', 'books.view']),
  (null, 'Ishchi xodim', false, array['production.view', 'production.manage']);

alter table internal_roles drop constraint internal_roles_role_check;
alter table internal_roles add constraint internal_roles_role_check check (role in ('PLATFORM_OWNER', 'PRINTORA_ADMIN', 'STAFF'));
alter table internal_roles add column position_id uuid references staff_positions(id);
update internal_roles set position_id = (select id from staff_positions where code = case role when 'PLATFORM_OWNER' then 'OWNER' else 'MANAGER' end);

-- role and position always agree; rows written the old way (seed, tests: role only) get their position here
create function internal_roles_position() returns trigger language plpgsql as $$
declare owner_pos boolean;
begin
  if new.position_id is null then
    if new.role = 'STAFF' then raise exception 'a staff member needs a position'; end if;
    select id into new.position_id from staff_positions where code = case new.role when 'PLATFORM_OWNER' then 'OWNER' else 'MANAGER' end;
  end if;
  select is_owner into owner_pos from staff_positions where id = new.position_id;
  if owner_pos is null then raise exception 'unknown position'; end if;
  if owner_pos then new.role := 'PLATFORM_OWNER';
  elsif new.role = 'PLATFORM_OWNER' then new.role := 'STAFF';
  end if;
  return new;
end $$;
create trigger internal_roles_position before insert or update on internal_roles
  for each row execute function internal_roles_position();
alter table internal_roles alter column position_id set not null;

-- ---- Owner-only management ----
create function app_is_owner() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select app_zone() = 'internal' and exists (
    select 1 from internal_roles r join staff_positions p on p.id = r.position_id where r.user_id = app_user_id() and p.is_owner)
$$;
revoke all on function app_is_owner() from public;
grant execute on function app_is_owner() to printora_app;

create function staff_audit(p_action text, p_entity_id text, p_details jsonb) returns void
  language sql security definer set search_path = public, pg_temp as $$
  insert into audit_log(actor_user_id, zone, action, entity, entity_id, details) values (app_user_id(), 'internal', p_action, 'staff', p_entity_id, p_details)
$$;
revoke all on function staff_audit(text, text, jsonb) from public;

-- create (p_id null) or change a position; the Owner position itself cannot be changed
create function staff_position_save(p_id uuid, p_name text, p_permissions text[]) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid;
begin
  if not app_is_owner() then raise exception 'owner only' using errcode = '42501'; end if;
  if p_id is null then
    insert into staff_positions(name, permissions) values (btrim(p_name), coalesce(p_permissions, '{}')) returning id into pid;
  else
    update staff_positions set name = btrim(p_name), permissions = coalesce(p_permissions, '{}'), updated_at = now()
     where id = p_id and not is_owner returning id into pid;
    if pid is null then raise exception 'position not found or it is the Owner position' using errcode = 'P0002'; end if;
  end if;
  perform staff_audit('staff.position_save', pid::text, jsonb_build_object('name', btrim(p_name), 'permissions', coalesce(p_permissions, '{}')));
  return pid;
end $$;

-- delete a position nobody holds (never a built-in one)
create function staff_position_delete(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_owner() then raise exception 'owner only' using errcode = '42501'; end if;
  if exists (select 1 from internal_roles where position_id = p_id) then raise exception 'position is in use' using errcode = 'P0003'; end if;
  delete from staff_positions where id = p_id and code is null;
  if not found then raise exception 'position not found or built-in' using errcode = 'P0002'; end if;
  perform staff_audit('staff.position_delete', p_id::text, '{}'::jsonb);
end $$;

-- add a staff member by phone (a new account, or an existing one that is not a customer), or move one to another position
create function staff_set(p_phone text, p_name text, p_position uuid, p_is_test boolean) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare u record; uid uuid; was_owner boolean; to_owner boolean;
begin
  if not app_is_owner() then raise exception 'owner only' using errcode = '42501'; end if;
  select is_owner into to_owner from staff_positions where id = p_position;
  if to_owner is null then raise exception 'position not found' using errcode = 'P0002'; end if;
  select id, is_test, status into u from users where phone = p_phone;
  if not found then
    insert into users(phone, full_name, is_test) values (p_phone, btrim(p_name), p_is_test) returning id into uid;
  else
    uid := u.id;
    if u.is_test <> p_is_test then raise exception 'test and real accounts cannot be mixed' using errcode = 'P0004'; end if;
    if exists (select 1 from memberships where user_id = uid) then raise exception 'this phone belongs to a customer' using errcode = 'P0005'; end if;
  end if;
  select p.is_owner into was_owner from internal_roles r join staff_positions p on p.id = r.position_id where r.user_id = uid;
  if coalesce(was_owner, false) and not to_owner
     and (select count(*) from internal_roles r join staff_positions p on p.id = r.position_id where p.is_owner) <= 1 then
    raise exception 'the last Owner cannot be moved to another position' using errcode = 'P0006';
  end if;
  insert into internal_roles(user_id, role, position_id, granted_by) values (uid, 'STAFF', p_position, app_user_id())
    on conflict (user_id) do update set position_id = excluded.position_id, granted_by = excluded.granted_by, granted_at = now();
  -- a changed position takes effect at once: the person signs in again
  update sessions set revoked_at = now() where user_id = uid and revoked_at is null and uid <> app_user_id();
  perform staff_audit('staff.set', uid::text, jsonb_build_object('position', p_position));
  return uid;
end $$;

-- remove a staff member: the account stays (history), the staff role and open sessions go
create function staff_remove(p_user uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare was_owner boolean;
begin
  if not app_is_owner() then raise exception 'owner only' using errcode = '42501'; end if;
  select p.is_owner into was_owner from internal_roles r join staff_positions p on p.id = r.position_id where r.user_id = p_user;
  if was_owner is null then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  if was_owner and (select count(*) from internal_roles r join staff_positions p on p.id = r.position_id where p.is_owner) <= 1 then
    raise exception 'the last Owner cannot be removed' using errcode = 'P0006';
  end if;
  delete from internal_roles where user_id = p_user;
  update sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  delete from telegram_links where user_id = p_user and org_id is null;  -- no more staff notifications
  perform staff_audit('staff.remove', p_user::text, '{}'::jsonb);
end $$;

revoke all on function staff_position_save(uuid, text, text[]) from public;
revoke all on function staff_position_delete(uuid) from public;
revoke all on function staff_set(text, text, uuid, boolean) from public;
revoke all on function staff_remove(uuid) from public;
grant execute on function staff_position_save(uuid, text, text[]) to printora_app;
grant execute on function staff_position_delete(uuid) to printora_app;
grant execute on function staff_set(text, text, uuid, boolean) to printora_app;
grant execute on function staff_remove(uuid) to printora_app;
