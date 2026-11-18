-- 026_paper_types — the customer chooses the paper of a book (PO decision 19.11.2026: «Qog'ozlar har xil bo'lishi mumkin
-- har bir kitobga alohida retsept yozish qiyin... A4 ning bir necha xil turi bor.» → option A: a dearer paper makes the
-- book dearer — «+X so'm per page»).
--   * paper types are a list PRINTORA keeps: name, the warehouse material it is (for the cost price), a surcharge per
--     page (0 for the usual paper), one default, active or hidden;
--   * a book may recommend a paper type (otherwise the default is recommended);
--   * an order line remembers the chosen paper and its surcharge per copy (pages × per-page surcharge) at order time —
--     the unit price of the line already includes it, so all existing total checks stay as they are;
--   * paper is no longer part of a book recipe: its cost follows the chosen paper.

create table paper_types (
  id                          uuid primary key default gen_random_uuid(),
  name                        text not null check (length(btrim(name)) between 2 and 80),
  item_id                     uuid references wh_items(id),
  surcharge_per_page_tiyin    bigint not null default 0 check (surcharge_per_page_tiyin between 0 and 1000000),
  is_default                  boolean not null default false,
  is_active                   boolean not null default true,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  constraint paper_types_default_active check (not is_default or is_active)
);
create unique index paper_types_name_uniq on paper_types(lower(btrim(name)));
create unique index paper_types_one_default on paper_types(is_default) where is_default;

-- the warehouse item behind a paper type must be a material
create function check_paper_type() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.item_id is not null and (select kind from wh_items where id = new.item_id) is distinct from 'MATERIAL' then
    raise exception 'a paper type must point to a material' using errcode = 'check_violation', constraint = 'paper_types_material_only';
  end if;
  return new;
end $$;
revoke all on function check_paper_type() from public;
create trigger paper_types_check before insert or update on paper_types for each row execute function check_paper_type();

alter table paper_types enable row level security;
alter table paper_types force row level security;
-- customers see the active list (names and surcharges are what they choose from); staff see and manage everything
create policy paper_types_select on paper_types for select using (app_is_internal() or (app_zone() = 'workspace' and is_active) or current_user = 'printora_migrator');
create policy paper_types_write on paper_types for all using (app_is_internal()) with check (app_is_internal());
create policy paper_types_migrator on paper_types for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select, insert on paper_types to printora_app;
grant update (name, item_id, surcharge_per_page_tiyin, is_default, is_active, updated_at) on paper_types to printora_app;

alter table books add column paper_type_id uuid references paper_types(id);
grant update (paper_type_id) on books to printora_app;

alter table order_items add column paper_type_id uuid references paper_types(id);
alter table order_items add column paper_name text check (paper_name is null or length(paper_name) <= 80);
alter table order_items add column paper_surcharge_tiyin bigint not null default 0 check (paper_surcharge_tiyin >= 0);
alter table order_items add constraint order_items_paper_within_price check (paper_surcharge_tiyin <= unit_price_tiyin);
alter table order_items add constraint order_items_paper_named check ((paper_type_id is null) = (paper_name is null));
