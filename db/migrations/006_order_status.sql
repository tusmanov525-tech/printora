-- 006_order_status — step 3: order status workflow (Kitob buyurtmalari v0.1).
-- Basis: PO decision 2026-11-09 item 5 (start step 3 after K-21); D-15 (RBAC, audit), D-24 (RLS), D-37.
--
-- Transition rules — v0.1 technical default (PROPOSED DEFAULT, replaceable after PO decision):
--   NEW → CONFIRMED → PRINTING → READY → DELIVERED   (one step forward at a time)
--   NEW or CONFIRMED → CANCELLED                     (a reason is required)
--   DELIVERED and CANCELLED are final. Cancelling after printing has started needs the stage-aware
--   cancellation rules of D-57 (PROPOSED DEFAULT) and is not offered in v0.1.
-- Only verified PRINTORA staff can change a status (orders_update policy uses app_is_internal(),
-- and since K-15 the runtime role may update only status and updated_at).

create function order_status_allowed(from_s text, to_s text) returns boolean
  language sql immutable as $$
  select (from_s, to_s) in (
    ('NEW', 'CONFIRMED'), ('CONFIRMED', 'PRINTING'), ('PRINTING', 'READY'), ('READY', 'DELIVERED'),
    ('NEW', 'CANCELLED'), ('CONFIRMED', 'CANCELLED'))
$$;
grant execute on function order_status_allowed(text, text) to printora_app;

-- The database refuses any other transition, whoever runs the statement.
create function check_order_status_change() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and not order_status_allowed(old.status, new.status) then
    raise exception 'order % status change % -> % is not allowed', old.id, old.status, new.status;
  end if;
  return new;
end $$;
create trigger orders_status_transition before update of status on orders
  for each row execute function check_order_status_change();

-- Status history: one row per real status change, written ONLY by the trigger below.
create table order_status_events (
  id           bigint generated always as identity primary key,
  order_id     uuid not null,
  org_id       uuid not null,
  from_status  text not null,
  to_status    text not null check (to_status in ('NEW', 'CONFIRMED', 'PRINTING', 'READY', 'DELIVERED', 'CANCELLED')),
  note         text check (note is null or length(note) <= 500),
  changed_by   uuid references users(id),
  changed_at   timestamptz not null default now(),
  -- same organisation as the order (tenant integrity, like order_items)
  constraint order_status_events_order_org_fk foreign key (order_id, org_id) references orders(id, org_id),
  constraint order_status_events_cancel_note check (to_status <> 'CANCELLED' or (note is not null and length(btrim(note)) > 0))
);
create index order_status_events_order_idx on order_status_events(order_id, id);

alter table order_status_events enable row level security;
alter table order_status_events force row level security;
-- read: PRINTORA staff, or the customer organisation that owns the order
create policy order_status_events_select on order_status_events for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
-- write: only the owner role, i.e. the SECURITY DEFINER trigger function below (and migrations)
create policy order_status_events_insert on order_status_events for insert
  with check (current_user = 'printora_migrator');
-- runtime role: read only — no INSERT/UPDATE/DELETE, so history cannot be forged, changed or removed
grant select on order_status_events to printora_app;

-- Records who changed the status, from what, to what, and the reason (transaction-local
-- setting app.status_note, set by the service just before the UPDATE).
create function record_order_status_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into order_status_events(order_id, org_id, from_status, to_status, note, changed_by)
  values (new.id, new.org_id, old.status, new.status,
          nullif(btrim(coalesce(current_setting('app.status_note', true), '')), ''), app_user_id());
  return null;
end $$;
revoke all on function record_order_status_change() from public;
create trigger orders_status_history after update of status on orders
  for each row when (old.status is distinct from new.status) execute function record_order_status_change();
