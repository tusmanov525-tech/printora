-- 003_orders — step 2: placing orders (Kitob buyurtmalari v0.1).
-- Who placed the order: the customer in /workspace, or PRINTORA staff on the customer's behalf.
alter table orders add column placed_via text not null default 'WORKSPACE'
  check (placed_via in ('WORKSPACE', 'PRINTORA'));

-- Integrity: an order line always belongs to the same organisation as its order
-- (composite FK), so a line can never be attached to another tenant's order.
alter table orders add constraint orders_id_org_uniq unique (id, org_id);
alter table order_items drop constraint order_items_order_id_fkey;
alter table order_items add constraint order_items_order_org_fk
  foreign key (order_id, org_id) references orders(id, org_id) on delete cascade;

-- Order total must equal the sum of its lines; checked at commit time.
create function check_order_total() returns trigger language plpgsql as $$
declare oid uuid;
        expected bigint;
        actual bigint;
begin
  if tg_table_name = 'orders' then oid := new.id;
  else oid := coalesce(new.order_id, old.order_id);
  end if;
  select coalesce(sum(line_total_tiyin), 0) into expected from order_items where order_id = oid;
  select total_tiyin into actual from orders where id = oid;
  if actual is not null and actual <> expected then
    raise exception 'order % total % does not match lines %', oid, actual, expected;
  end if;
  return null;
end $$;
create constraint trigger order_items_total_check after insert or update or delete on order_items
  deferrable initially deferred for each row execute function check_order_total();
create constraint trigger orders_total_check after update of total_tiyin on orders
  deferrable initially deferred for each row execute function check_order_total();
