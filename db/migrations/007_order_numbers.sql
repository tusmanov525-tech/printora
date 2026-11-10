-- 007_order_numbers — D-66: order numbers are sequential PER CUSTOMER ORGANISATION and shown with the
-- organisation's prefix (e.g. TMA-000001). Orders stay uniquely identified by UUID.
-- Q-50 (PO decision 2026-11-09): the prefix is given by PRINTORA staff when the organisation is registered;
-- 2–4 capital Latin letters; different for every organisation; never changed afterwards.
-- PO decision 2026-11-09 (item 4): existing test orders may be renumbered; a prefix is mandatory.

-- ---------- organisation prefix ----------
alter table organizations add column order_prefix text;
alter table organizations add constraint organizations_order_prefix_format check (order_prefix ~ '^[A-Z]{2,4}$');
alter table organizations add constraint organizations_order_prefix_uniq unique (order_prefix);

-- Existing rows: v0.1 holds TEST data only (D-65). Test organisations get TAA, TAB, … in creation order.
-- A real (non-test) organisation stops the migration: its prefix must be chosen by PRINTORA staff.
do $$
declare
  r record;
  n int := 0;
begin
  if exists (select 1 from organizations where not is_test and order_prefix is null) then
    raise exception '007: a non-test organisation has no order prefix — PRINTORA staff must assign it first';
  end if;
  for r in select id from organizations where order_prefix is null order by created_at, id loop
    update organizations set order_prefix = 'T' || chr(65 + n / 26) || chr(65 + n % 26) where id = r.id;
    n := n + 1;
  end loop;
end $$;
alter table organizations alter column order_prefix set not null;

-- The prefix can never change once given (whoever runs the statement).
create function check_order_prefix_immutable() returns trigger language plpgsql as $$
begin
  if new.order_prefix is distinct from old.order_prefix then
    raise exception 'organization % order prefix cannot be changed', old.id;
  end if;
  return new;
end $$;
create trigger organizations_prefix_immutable before update of order_prefix on organizations
  for each row execute function check_order_prefix_immutable();

-- ---------- per-organisation order number ----------
alter table orders add column org_number int;
-- renumber existing (test) orders 1, 2, 3 … per organisation in the order they were placed
update orders o set org_number = x.rn
  from (select id, row_number() over (partition by org_id order by created_at, number) as rn from orders) x
 where x.id = o.id;
-- the UPDATE queued the deferred total check (004); run it now so the table can be altered below
set constraints all immediate;

-- Counter per organisation. Only the owner role touches it (the SECURITY DEFINER trigger below);
-- the runtime role has no privileges at all, so numbers cannot be read, reset or skipped from the app.
create table order_number_counters (
  org_id       uuid primary key references organizations(id),
  last_number  int not null check (last_number >= 0)
);
alter table order_number_counters enable row level security;
alter table order_number_counters force row level security;
create policy order_number_counters_owner on order_number_counters for all
  using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
insert into order_number_counters(org_id, last_number)
  select org_id, max(org_number) from orders group by org_id;

-- Next number for the organisation, taken inside the inserting transaction. ON CONFLICT … DO UPDATE locks
-- the organisation's counter row, so parallel orders of one organisation get distinct consecutive numbers;
-- if the order is refused or rolled back, the counter change is rolled back too (no gaps from failures).
-- Any org_number sent by the caller is overwritten.
create function assign_order_number() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into order_number_counters as c (org_id, last_number) values (new.org_id, 1)
    on conflict (org_id) do update set last_number = c.last_number + 1
    returning c.last_number into new.org_number;
  return new;
end $$;
revoke all on function assign_order_number() from public;
create trigger orders_assign_number before insert on orders
  for each row execute function assign_order_number();

alter table orders alter column org_number set not null;
alter table orders add constraint orders_org_number_uniq unique (org_id, org_number);
-- The global orders.number sequence stays as an internal column only; it is no longer shown or returned
-- (it revealed the total number of orders of all customers). Since K-15 neither column is updatable by the app.
