-- 058_purchase_orders — PO 30.11.2026: «Ha, shuni qil» (proposal: from «Xarid rejasi» make an order to a supplier; «Kutilayotgan
-- kirimlar» shows what is coming and when; «Keldi» writes the warehouse arrival (and the supplier debt or the payment) by itself;
-- a part that has not come yet keeps waiting; the plan counts what is already ordered).
--   * an order: supplier, expected day, note; its lines: material, quantity, price per unit; never deleted — cancelled with a reason;
--   * an arrival is a normal warehouse IN (023/024) that names its order line; voiding that move gives the quantity back.

create table purchase_orders (
  id             bigint generated always as identity primary key,
  supplier_id    uuid references wh_suppliers(id),
  supplier_name  text not null check (length(btrim(supplier_name)) between 2 and 120),
  expected_on    date,
  note           text check (note is null or length(note) <= 500),
  status         text not null default 'OPEN' check (status in ('OPEN', 'CLOSED', 'CANCELLED')),
  cancel_reason  text check (cancel_reason is null or length(btrim(cancel_reason)) between 3 and 500),
  is_test        boolean not null,
  created_by     uuid not null references users(id),
  created_at     timestamptz not null default now(),
  closed_at      timestamptz,
  constraint purchase_orders_cancel check ((status = 'CANCELLED') = (cancel_reason is not null))
);
create table purchase_order_lines (
  id           bigint generated always as identity primary key,
  po_id        bigint not null references purchase_orders(id),
  item_id      uuid not null references wh_items(id),
  qty          numeric(14,3) not null check (qty > 0),
  price_tiyin  bigint not null check (price_tiyin > 0 and price_tiyin <= 9000000000000000),  -- per unit
  unique (po_id, item_id)
);
alter table wh_moves add column po_line_id bigint references purchase_order_lines(id);
alter table wh_moves add constraint wh_moves_po_line_in check (po_line_id is null or kind = 'IN');
create index wh_moves_po_line_idx on wh_moves(po_line_id) where po_line_id is not null;

alter table purchase_orders enable row level security;
alter table purchase_orders force row level security;
alter table purchase_order_lines enable row level security;
alter table purchase_order_lines force row level security;
create policy purchase_orders_staff on purchase_orders for select using (app_is_internal() or current_user = 'printora_migrator');
create policy purchase_orders_insert on purchase_orders for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy purchase_orders_update on purchase_orders for update using (app_is_internal()) with check (app_is_internal());
create policy purchase_order_lines_staff on purchase_order_lines for select using (app_is_internal() or current_user = 'printora_migrator');
create policy purchase_order_lines_insert on purchase_order_lines for insert with check (current_user = 'printora_migrator' or app_is_internal());
grant select, insert on purchase_orders, purchase_order_lines to printora_app;
grant update (status, cancel_reason, closed_at) on purchase_orders to printora_app;
