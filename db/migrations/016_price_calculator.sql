-- 016_price_calculator — "Kitob narxi kalkulyatori" (PO decision 14.11.2026).
-- PO: admin enters every price by hand; a new price counts FROM THE DATE it is entered for and never changes
-- earlier prices; admin can add or remove any service; quantity rules (e.g. from 100 copies: free delivery in
-- Namangan region; from 500 copies: 5 %).
--   price_items        — services: PAGE (price per page), COVER / EXTRA (price per copy)
--   price_item_prices  — dated prices; the price in force on a day is the latest one with valid_from <= that day
--   price_rules        — quantity rules: from N copies → discount percent and/or a note
-- These are PRINTORA's own tariffs (configuration, not customer data). No prices are invented here:
-- the services PO listed are created WITHOUT a price; admin fills them in.

create table price_items (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('PAGE', 'COVER', 'EXTRA')),
  name        text not null check (length(btrim(name)) between 2 and 80),
  sort        int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid references users(id)
);

create table price_item_prices (
  id           bigint generated always as identity primary key,
  item_id      uuid not null references price_items(id),
  price_tiyin  bigint not null check (price_tiyin >= 0 and price_tiyin <= 10000000000),
  valid_from   date not null,
  set_by       uuid references users(id),
  created_at   timestamptz not null default now(),
  constraint price_item_prices_one_per_day unique (item_id, valid_from)
);

create table price_rules (
  id                uuid primary key default gen_random_uuid(),
  min_copies        int not null check (min_copies between 1 and 1000000),
  discount_percent  numeric(5,2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  note              text check (note is null or length(note) <= 200),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references users(id),
  constraint price_rules_has_effect check (discount_percent > 0 or length(btrim(coalesce(note, ''))) > 0)
);

alter table price_items enable row level security;
alter table price_items force row level security;
alter table price_item_prices enable row level security;
alter table price_item_prices force row level security;
alter table price_rules enable row level security;
alter table price_rules force row level security;

-- read: PRINTORA staff and logged-in customers (the customer calculator); write: PRINTORA staff only
create policy price_items_select on price_items for select using (app_zone() in ('internal', 'workspace'));
create policy price_items_write on price_items for all using (app_is_internal()) with check (app_is_internal());
create policy price_item_prices_select on price_item_prices for select using (app_zone() in ('internal', 'workspace'));
create policy price_item_prices_write on price_item_prices for all using (app_is_internal()) with check (app_is_internal());
create policy price_rules_select on price_rules for select using (app_zone() in ('internal', 'workspace'));
create policy price_rules_write on price_rules for all using (app_is_internal()) with check (app_is_internal());

grant select, insert on price_items to printora_app;
grant update (name, sort, is_active) on price_items to printora_app;
grant select, insert on price_item_prices to printora_app;
grant update (price_tiyin, set_by) on price_item_prices to printora_app;   -- same-day / future correction only (trigger)
grant select, insert on price_rules to printora_app;
grant update (min_copies, discount_percent, note, is_active, updated_at, updated_by) on price_rules to printora_app;

-- PO: "avvalgi narxlar o'zgarib ketmasligi kerak" — a price can be entered only for today or a later day, and a
-- price whose day has already passed can never be changed or deleted (the owner role, used by tests, may backdate
-- an INSERT but cannot change or delete a past price either).
create function check_price_history() returns trigger language plpgsql as $$
declare today date := (now() at time zone 'Asia/Tashkent')::date;
begin
  if tg_op = 'DELETE' then
    raise exception 'price history is never deleted';
  elsif tg_op = 'INSERT' then
    if new.valid_from < today and current_user <> 'printora_migrator' then
      raise exception 'a price can start today or later, not on a past date (%)', new.valid_from;
    end if;
  else -- UPDATE
    if old.valid_from < today then
      raise exception 'a past price (from %) cannot be changed', old.valid_from;
    end if;
    if new.item_id <> old.item_id or new.valid_from <> old.valid_from then
      raise exception 'only the amount of a not-yet-passed price can be corrected';
    end if;
  end if;
  return new;
end $$;
create trigger price_item_prices_history before insert or update or delete on price_item_prices
  for each row execute function check_price_history();

-- the services and rules PO listed (14.11.2026) — no prices; admin enters them
insert into price_items(kind, name, sort) values
  ('PAGE', 'A5 oq-qora bet', 10), ('PAGE', 'A4 oq-qora bet', 20), ('PAGE', 'A5 rangli bet', 30), ('PAGE', 'A4 rangli bet', 40),
  ('COVER', 'A3 muqova', 10), ('COVER', 'A4 muqova', 20), ('COVER', 'Prujinali', 30);
insert into price_rules(min_copies, discount_percent, note) values
  (100, 0, 'Namangan viloyati bo‘yicha yetkazib berish bepul'),
  (500, 5, null);
