-- 011_order_delivery — delivery details as their own fields (PO decisions 10.11.2026 and 13.11.2026).
-- Until now (presentation demo v0.1) recipient, phone and address were written into the order note.
--   * orders get delivery_name, delivery_phone, delivery_address — all three set or all three empty;
--   * existing orders are NOT changed (their notes stay as they are; nothing is copied or parsed);
--   * PO 13.11.2026, option (b): after the order is placed ONLY PRINTORA staff may change the delivery
--     details, with a reason, and every change is kept in a history table; the customer cannot change them
--     (orders_update already allows staff only). Not after DELIVERED or CANCELLED (final statuses).
--   * the history (with its reason) is internal: customers see only the current details
--     (same rule as internal notes and payment void reasons, PO 09.11.2026).

alter table orders
  add column delivery_name    text,
  add column delivery_phone   text,
  add column delivery_address text;

-- CHECK passes on NULL, so the whole expression is wrapped in coalesce(..., false) (lesson from 009)
alter table orders add constraint orders_delivery_complete check (coalesce(
  (delivery_name is null and delivery_phone is null and delivery_address is null)
  or (length(btrim(delivery_name)) between 2 and 120
      and delivery_phone ~ '^\+998[0-9]{9}$'
      and length(btrim(delivery_address)) between 5 and 300),
  false));

-- runtime role: staff may now also update the three delivery columns (K-15 column list extended)
grant update (delivery_name, delivery_phone, delivery_address) on orders to printora_app;

-- A change after placing needs a reason (transaction-local app.delivery_reason) and an open order.
create function check_order_delivery_change() returns trigger language plpgsql as $$
begin
  if (new.delivery_name, new.delivery_phone, new.delivery_address)
     is distinct from (old.delivery_name, old.delivery_phone, old.delivery_address) then
    if old.status in ('DELIVERED', 'CANCELLED') then
      raise exception 'order %: delivery details cannot change after %', old.id, old.status;
    end if;
    if length(btrim(coalesce(current_setting('app.delivery_reason', true), ''))) < 3 then
      raise exception 'order %: a reason (at least 3 characters) is required to change delivery details', old.id;
    end if;
  end if;
  return new;
end $$;
create trigger orders_delivery_change before update of delivery_name, delivery_phone, delivery_address on orders
  for each row execute function check_order_delivery_change();

-- History: one row per real change, written ONLY by the trigger below.
create table order_delivery_events (
  id           bigint generated always as identity primary key,
  order_id     uuid not null,
  org_id       uuid not null,
  old_name     text, old_phone text, old_address text,
  new_name     text, new_phone text, new_address text,
  reason       text not null check (length(btrim(reason)) between 3 and 500),
  changed_by   uuid references users(id),
  changed_at   timestamptz not null default now(),
  constraint order_delivery_events_order_org_fk foreign key (order_id, org_id) references orders(id, org_id)
);
create index order_delivery_events_order_idx on order_delivery_events(order_id, id);

alter table order_delivery_events enable row level security;
alter table order_delivery_events force row level security;
-- read: PRINTORA staff only (the reason is internal)
create policy order_delivery_events_select on order_delivery_events for select using (app_is_internal());
-- write: only the owner role, i.e. the SECURITY DEFINER trigger function below (and migrations)
create policy order_delivery_events_insert on order_delivery_events for insert
  with check (current_user = 'printora_migrator');
grant select on order_delivery_events to printora_app;

create function record_order_delivery_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into order_delivery_events(order_id, org_id, old_name, old_phone, old_address, new_name, new_phone, new_address, reason, changed_by)
  values (new.id, new.org_id, old.delivery_name, old.delivery_phone, old.delivery_address,
          new.delivery_name, new.delivery_phone, new.delivery_address,
          btrim(current_setting('app.delivery_reason', true)), app_user_id());
  return null;
end $$;
revoke all on function record_order_delivery_change() from public;
create trigger orders_delivery_history after update of delivery_name, delivery_phone, delivery_address on orders
  for each row when ((old.delivery_name, old.delivery_phone, old.delivery_address)
                     is distinct from (new.delivery_name, new.delivery_phone, new.delivery_address))
  execute function record_order_delivery_change();
