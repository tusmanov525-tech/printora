-- 029_auto_paper_out — paper leaves the warehouse when printing starts (PO decision 19.11.2026: «Kitob buyurtma bo'lib,
-- ishlab chiqarish boshlangan qog'ozlar ombordan chiqim bo'lishi kerak... A4 ... 101 betlik kitob ... 51 ta qog'oz ...
-- A5 ... 26 ta» + if the stock is short: «Ogohlantirsin, to'xtatmasin»).
--   * sheets for one copy: A4 = pages ÷ 2, A5 = pages ÷ 4, a remainder takes one more sheet; × copies of the line;
--   * the sheets go out of the warehouse material behind the chosen paper type, converted to its unit with
--     sheets_per_unit (e.g. 1 pachka = 500 varaq; a material counted in sheets has 1);
--   * if the stock is short, what is there goes out and the rest is recorded as a shortage — printing is not stopped;
--   * one record per order and material (needed, taken); the warehouse movement is an ordinary OUT, voidable as usual.

alter table wh_items add column sheets_per_unit numeric(14,3) check (sheets_per_unit > 0);
alter table wh_items add constraint wh_items_sheets_material check (sheets_per_unit is null or kind = 'MATERIAL');
grant update (sheets_per_unit) on wh_items to printora_app;

alter table wh_moves add column auto boolean not null default false;

create table wh_order_paper (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references orders(id),
  item_id     uuid not null references wh_items(id),
  sheets      int not null check (sheets > 0),
  needed      numeric(14,3) not null check (needed > 0),       -- in the material's unit
  taken       numeric(14,3) not null check (taken >= 0 and taken <= needed),
  move_id     bigint references wh_moves(id),
  is_test     boolean not null,
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now(),
  constraint wh_order_paper_one unique (order_id, item_id)
);
alter table wh_order_paper enable row level security;
alter table wh_order_paper force row level security;
create policy wh_order_paper_select on wh_order_paper for select using (app_is_internal() or current_user = 'printora_migrator');
create policy wh_order_paper_insert on wh_order_paper for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
grant select, insert on wh_order_paper to printora_app;
