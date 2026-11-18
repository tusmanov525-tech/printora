-- 023_warehouse — «Ombor» (PO decision 18.11.2026: «Omborni shakllantirishimiz kerak... Ombor bo'limini ochamiz.
-- Ichida maxsulotlar va tayyor kitoblar ombori bo'limchalari bo'ladi.»).
--   * two kinds of stock: materials (paper, ink, covers… — any unit) and finished books (catalogue books, pieces);
--   * movements: IN (arrived / printed), OUT (used / handed out, optionally for an order), ADJUST (stock count —
--     the difference between what was counted and what the system had, with a reason);
--   * stock = IN − OUT ± ADJUST; it can never go below zero (checked by the database under a row lock);
--   * an arrival may also be written to «Moliya» as an expense (022) — linked, voided together;
--   * nothing is edited or deleted: a wrong movement is voided with a reason; test and real data never mix;
--   * only PRINTORA staff (RLS); in the app the new rights warehouse.view / warehouse.manage — Owner by default.

alter table staff_positions drop constraint staff_positions_permissions_check;
alter table staff_positions add constraint staff_positions_permissions_check check (permissions <@ array[
  'dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'books.view', 'books.manage',
  'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage',
  'messages.manage', 'finance.view', 'finance.manage', 'warehouse.view', 'warehouse.manage']);

create table wh_items (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('MATERIAL', 'BOOK')),
  name        text check (name is null or length(btrim(name)) between 2 and 120),   -- MATERIAL only
  unit        text check (unit is null or length(btrim(unit)) between 1 and 20),     -- MATERIAL only (books: dona)
  book_id     uuid unique references books(id),                                       -- BOOK only
  min_qty     numeric(14,3) not null default 0 check (min_qty >= 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint wh_items_shape check (
    (kind = 'MATERIAL' and name is not null and unit is not null and book_id is null)
    or (kind = 'BOOK' and book_id is not null and name is null and unit is null))
);
create unique index wh_items_material_name on wh_items(lower(btrim(name))) where kind = 'MATERIAL';

create table wh_moves (
  id                bigint generated always as identity primary key,
  item_id           uuid not null references wh_items(id),
  kind              text not null check (kind in ('IN', 'OUT', 'ADJUST')),
  qty               numeric(14,3) not null,               -- IN/OUT: > 0; ADJUST: signed difference, ≠ 0
  counted           numeric(14,3),                         -- ADJUST: what was counted
  cost_tiyin        bigint check (cost_tiyin is null or (cost_tiyin > 0 and cost_tiyin <= 9000000000000000)),  -- IN: total paid
  supplier          text check (supplier is null or length(supplier) <= 200),
  order_id          uuid references orders(id),           -- OUT: for which order (optional)
  finance_entry_id  bigint references finance_entries(id),
  move_date         date not null,
  note              text check (note is null or length(note) <= 500),
  is_test           boolean not null,
  created_by        uuid not null references users(id),
  created_at        timestamptz not null default now(),
  voided_at         timestamptz,
  voided_by         uuid references users(id),
  void_reason       text,
  constraint wh_moves_shape check (
    (kind = 'IN' and qty > 0 and counted is null and order_id is null)
    or (kind = 'OUT' and qty > 0 and counted is null and cost_tiyin is null and finance_entry_id is null)
    or (kind = 'ADJUST' and qty <> 0 and counted is not null and counted >= 0 and cost_tiyin is null and order_id is null
        and finance_entry_id is null and length(btrim(coalesce(note, ''))) >= 3)),
  constraint wh_moves_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);
create index wh_moves_item_idx on wh_moves(item_id, is_test) where voided_at is null;
create index wh_moves_date_idx on wh_moves(is_test, move_date desc);

alter table wh_items enable row level security;
alter table wh_items force row level security;
alter table wh_moves enable row level security;
alter table wh_moves force row level security;
create policy wh_items_staff on wh_items for all using (app_is_internal()) with check (app_is_internal());
create policy wh_items_migrator on wh_items for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy wh_moves_select on wh_moves for select using (app_is_internal() or current_user = 'printora_migrator');
create policy wh_moves_insert on wh_moves for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy wh_moves_update on wh_moves for update using (app_is_internal()) with check (app_is_internal());
grant select, insert on wh_items to printora_app;
grant update (name, unit, min_qty, is_active) on wh_items to printora_app;
grant select, insert on wh_moves to printora_app;
grant update (voided_at, voided_by, void_reason) on wh_moves to printora_app;

-- current stock of one item (test or real), active movements only
create function wh_stock(p_item uuid, p_is_test boolean) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(case kind when 'IN' then qty when 'OUT' then -qty else qty end), 0)
    from wh_moves where item_id = p_item and is_test = p_is_test and voided_at is null
$$;
revoke all on function wh_stock(uuid, boolean) from public;
grant execute on function wh_stock(uuid, boolean) to printora_app;

-- a new movement: not voided at birth; not dated in the future; test/real as its author; the stock never goes below
-- zero (the item row is locked, so two movements entered at the same moment are checked one after the other);
-- an ADJUST must match the stock at that moment (counted − stock).
create function check_wh_move_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare author_test boolean; stock numeric;
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'a movement cannot be created already voided';
  end if;
  if new.move_date > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'movement date is in the future' using errcode = 'check_violation', constraint = 'wh_moves_not_future';
  end if;
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'wh_moves_test_data_separation';
  end if;
  perform 1 from wh_items where id = new.item_id for update;
  stock := wh_stock(new.item_id, new.is_test);
  if new.kind = 'OUT' and new.qty > stock then
    raise exception 'not enough in stock: % < %', stock, new.qty using errcode = 'check_violation', constraint = 'wh_moves_not_below_zero';
  end if;
  if new.kind = 'ADJUST' and new.qty <> new.counted - stock then
    raise exception 'count changed meanwhile' using errcode = 'check_violation', constraint = 'wh_moves_adjust_stale';
  end if;
  return new;
end $$;
revoke all on function check_wh_move_insert() from public;
create trigger wh_moves_check_insert before insert on wh_moves for each row execute function check_wh_move_insert();

-- immutable except for being voided once, by the current user; voiding must not leave the stock below zero
create function check_wh_move_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare stock numeric; effect numeric;
begin
  if old.voided_at is not null then raise exception 'movement % is already voided', old.id; end if;
  if (new.item_id, new.kind, new.qty, new.counted, new.cost_tiyin, new.supplier, new.order_id, new.finance_entry_id, new.move_date, new.note, new.is_test, new.created_by, new.created_at)
     is distinct from (old.item_id, old.kind, old.qty, old.counted, old.cost_tiyin, old.supplier, old.order_id, old.finance_entry_id, old.move_date, old.note, old.is_test, old.created_by, old.created_at) then
    raise exception 'movement % cannot be edited — void it with a reason and enter a new one', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'movement % must be voided in the name of the current user', old.id;
  end if;
  perform 1 from wh_items where id = old.item_id for update;
  stock := wh_stock(old.item_id, old.is_test);
  effect := case old.kind when 'IN' then old.qty when 'OUT' then -old.qty else old.qty end;
  if stock - effect < 0 then
    raise exception 'voiding would leave the stock below zero' using errcode = 'check_violation', constraint = 'wh_moves_void_below_zero';
  end if;
  return new;
end $$;
revoke all on function check_wh_move_update() from public;
create trigger wh_moves_check_update before update on wh_moves for each row execute function check_wh_move_update();

create function check_wh_item_update() returns trigger language plpgsql as $$
begin
  if (new.kind, new.book_id) is distinct from (old.kind, old.book_id) then raise exception 'item kind and book cannot change'; end if;
  return new;
end $$;
create trigger wh_items_check_update before update on wh_items for each row execute function check_wh_item_update();
