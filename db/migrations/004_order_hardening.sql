-- 004_order_hardening — fixes for review №3 findings K-09…K-13 (ChatGPT, 2026-11-08).

-- K-09: customers may only READ and CREATE their own orders. Changing status/total and
-- deleting are not customer rights. Orders are financial records: nobody deletes them through
-- the application (cancellation will be a status in step 3).
drop policy orders_tenant on orders;
drop policy order_items_tenant on order_items;

create policy orders_select on orders for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy orders_insert on orders for insert
  with check (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy orders_update on orders for update
  using (app_is_internal()) with check (app_is_internal());

create policy order_items_select on order_items for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy order_items_insert on order_items for insert
  with check (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));

-- K-09 / K-10: order lines are immutable once written; orders are never deleted by the app.
revoke update, delete on order_items from printora_app;
revoke delete on orders from printora_app;

-- K-10 / K-11: integrity check covers BOTH the old and the new order of a changed line,
-- and an order must have at least one line. Checked at commit (deferred).
create or replace function check_order_total() returns trigger language plpgsql as $$
declare
  ids uuid[];
  oid uuid;
  actual bigint;
  expected bigint;
  n int;
begin
  if tg_table_name = 'orders' then
    ids := array[new.id];
  else
    ids := array_remove(array[
      case when tg_op <> 'INSERT' then old.order_id end,
      case when tg_op <> 'DELETE' then new.order_id end
    ], null);
  end if;
  for oid in select distinct x from unnest(ids) as x loop
    select total_tiyin into actual from orders where id = oid;
    continue when actual is null; -- order itself no longer exists
    select count(*), coalesce(sum(line_total_tiyin), 0) into n, expected from order_items where order_id = oid;
    if n = 0 then
      raise exception 'order % has no lines', oid;
    end if;
    if actual <> expected then
      raise exception 'order % total % does not match lines %', oid, actual, expected;
    end if;
  end loop;
  return null;
end $$;

drop trigger orders_total_check on orders;
create constraint trigger orders_total_check after insert or update on orders
  deferrable initially deferred for each row execute function check_order_total();

-- K-12: money limits keep every amount far below JavaScript's safe integer range (9.007e15).
-- Max book price 100 000 000 so'm; max order = 1e10 tiyin × 10 000 × 50 lines = 5e15 tiyin.
alter table books add constraint books_price_cap check (price_tiyin <= 10000000000);
alter table book_prices add constraint book_prices_price_cap check (price_tiyin <= 10000000000);
alter table order_items add constraint order_items_line_cap check (line_total_tiyin <= 9000000000000000);
alter table orders add constraint orders_total_cap check (total_tiyin <= 9000000000000000);
