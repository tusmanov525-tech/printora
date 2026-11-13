-- 012_order_receipt — confirming that the books reached the customer (PO decision 13.11.2026).
-- PO: «"b" bo'la qolsin. chunki ko'pincha taksidan berib yuboriladi... Doimiy mijozlarimiz o'zi tasdiqlasin va
-- ikkinchi variant sifatida admin yetib borganini bilgandan keyin tasdiqlasa ham bo'ladi.»
-- Two ways to reach DELIVERED, both leave a record that cannot be changed afterwards:
--   CUSTOMER — the customer confirms in their own cabinet (who received it; optional comment),
--              only through confirm_order_received(), only for their own organisation's READY order;
--   STAFF    — PRINTORA staff confirm after learning that the books arrived, with a note how they know.
-- The database refuses DELIVERED without such a record (this replaces the local-only K-23 switch).
-- Orders delivered before this migration keep no record (nothing is changed or invented for them).

alter table orders
  add column received_via  text check (received_via in ('CUSTOMER', 'STAFF')),
  add column received_name text,
  add column received_note text,
  add column received_by   uuid references users(id),
  add column received_at   timestamptz;

alter table orders add constraint orders_received_complete check (coalesce(
  (received_via is null and received_name is null and received_note is null and received_by is null and received_at is null)
  or (received_via is not null and received_by is not null and received_at is not null
      and (received_name is null or length(btrim(received_name)) between 2 and 120)
      and (received_note is null or length(btrim(received_note)) between 1 and 500)
      and (received_via <> 'CUSTOMER' or received_name is not null)
      and (received_via <> 'STAFF' or length(btrim(received_note)) >= 3)),
  false));

-- staff confirm through a normal status update (orders_update: staff only)
grant update (received_via, received_name, received_note) on orders to printora_app;

create function check_order_receipt() returns trigger language plpgsql as $$
begin
  if new.status = 'DELIVERED' and old.status is distinct from 'DELIVERED' then
    if new.received_via is null then
      raise exception 'order %: DELIVERED needs a receipt confirmation (by the customer, or by staff with a note)', old.id;
    end if;
    if new.received_via = 'STAFF' and not app_is_internal() then
      raise exception 'order %: only PRINTORA staff confirm as STAFF', old.id;
    end if;
    if new.received_via = 'CUSTOMER' and current_user <> 'printora_migrator' then
      raise exception 'order %: a customer confirms only through confirm_order_received()', old.id;
    end if;
    new.received_by := app_user_id();
    new.received_at := now();
    if new.received_by is null then
      raise exception 'order %: who confirmed the receipt is unknown', old.id;
    end if;
  elsif (new.received_via, new.received_name, new.received_note, new.received_by, new.received_at)
        is distinct from (old.received_via, old.received_name, old.received_note, old.received_by, old.received_at) then
    raise exception 'order %: the receipt record is written only together with DELIVERED and never changes', old.id;
  end if;
  return new;
end $$;
create trigger orders_receipt before update on orders
  for each row execute function check_order_receipt();

-- The SECURITY DEFINER function below runs as the table owner; FORCE RLS applies to the owner too,
-- so the update policy must let the owner role through (as orders_insert already does since 005).
drop policy orders_update on orders;
create policy orders_update on orders for update
  using (app_is_internal() or current_user = 'printora_migrator')
  with check (app_is_internal() or current_user = 'printora_migrator');

-- Customer confirmation: own organisation, member of it, order READY. Writes the status history too
-- (record_order_status_change reads app.status_note).
create function confirm_order_received(p_order uuid, p_name text, p_note text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  if app_zone() <> 'workspace' or app_org_id() is null or app_user_id() is null then
    raise exception 'only a customer confirms receipt here';
  end if;
  select id, org_id, status into o from orders where id = p_order for update;
  if not found or o.org_id <> app_org_id()
     or not exists (select 1 from memberships m where m.user_id = app_user_id() and m.org_id = o.org_id) then
    raise exception 'order % not found', p_order;
  end if;
  if o.status <> 'READY' then
    raise exception 'order % is %, not READY', p_order, o.status;
  end if;
  perform set_config('app.status_note', 'Mijoz qabul qilganini tasdiqladi: ' || btrim(coalesce(p_name, '')), true);
  update orders set status = 'DELIVERED', updated_at = now(), received_via = 'CUSTOMER',
         received_name = btrim(p_name), received_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_order;
end $$;
revoke all on function confirm_order_received(uuid, text, text) from public;
grant execute on function confirm_order_received(uuid, text, text) to printora_app;
