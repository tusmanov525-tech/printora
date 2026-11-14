-- 019_staff_archive — archive of staff who left (PO decision 15.11.2026: «Ha, Arxiv tugmasini qo'shaylik»).
-- When the Owner removes a staff member, one row is kept: who, which position, from when to when, removed by whom.
-- The Owner sees the archive and can take a person back (through staff_set, as for any new staff member).
-- Rows are written only by staff_remove() and are never changed or deleted. Staff removed before this migration
-- are not in the archive (nothing is invented for them).

create table staff_archive (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references users(id),
  position_id    uuid,                      -- no foreign key: the position may be deleted later; the name below stays
  position_name  text not null,
  hired_at       timestamptz,
  removed_at     timestamptz not null default now(),
  removed_by     uuid references users(id)
);
create index staff_archive_user_idx on staff_archive(user_id, removed_at desc);

alter table staff_archive enable row level security;
alter table staff_archive force row level security;
create policy staff_archive_select on staff_archive for select using (app_is_owner() or current_user = 'printora_migrator');
create policy staff_archive_write on staff_archive for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on staff_archive to printora_app;

create or replace function staff_remove(p_user uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  if not app_is_owner() then raise exception 'owner only' using errcode = '42501'; end if;
  select p.is_owner, p.id as position_id, p.name as position_name, ir.granted_at into r
    from internal_roles ir join staff_positions p on p.id = ir.position_id where ir.user_id = p_user;
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  if r.is_owner and (select count(*) from internal_roles ir join staff_positions p on p.id = ir.position_id where p.is_owner) <= 1 then
    raise exception 'the last Owner cannot be removed' using errcode = 'P0006';
  end if;
  insert into staff_archive(user_id, position_id, position_name, hired_at, removed_by)
    values (p_user, r.position_id, r.position_name, r.granted_at, app_user_id());
  delete from internal_roles where user_id = p_user;
  update sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  delete from telegram_links where user_id = p_user and org_id is null;  -- no more staff notifications
  perform staff_audit('staff.remove', p_user::text, jsonb_build_object('position', r.position_name));
end $$;
