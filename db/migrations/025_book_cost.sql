-- 025_book_cost — cost price of a book from its materials (PO decision 19.11.2026: «Har bir kitobga endi nima mahsulot
-- ketishini yozib chiqishimiz kerak. Shunda bitta kitobning printoraga tushadigan tannarxi kelib chiqadi.» + for ink and
-- glue the rule «1 birlikdan nechta chiqadi» — «Ha, shu usul ma'qul, boshla»).
--   * a material may carry a usage rule: one unit of it is enough for N pages (ink, paper) or for N books (glue, cover);
--   * a book's recipe lists the materials it uses, with a factor (e.g. 2 covers); no rule = `factor` units per book;
--   * the price of a material = its latest priced arrival in the warehouse (023/024) — computed in the app;
--   * recipes are configuration (staff only); lines can be removed; prices and amounts are never stored here.

alter table wh_items add column usage_basis text check (usage_basis in ('PAGE', 'BOOK'));
alter table wh_items add column usage_yield numeric(14,3) check (usage_yield > 0);
alter table wh_items add constraint wh_items_usage_rule check ((usage_basis is null) = (usage_yield is null) and (usage_basis is null or kind = 'MATERIAL'));
grant update (usage_basis, usage_yield) on wh_items to printora_app;

create table book_recipe (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references books(id),
  item_id     uuid not null references wh_items(id),
  factor      numeric(10,3) not null default 1 check (factor > 0 and factor <= 1000),
  created_at  timestamptz not null default now(),
  constraint book_recipe_one unique (book_id, item_id)
);
create index book_recipe_item_idx on book_recipe(item_id);

-- only materials go into a recipe
create function check_book_recipe() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select kind from wh_items where id = new.item_id) is distinct from 'MATERIAL' then
    raise exception 'only materials can be part of a recipe' using errcode = 'check_violation', constraint = 'book_recipe_material_only';
  end if;
  return new;
end $$;
revoke all on function check_book_recipe() from public;
create trigger book_recipe_check before insert or update on book_recipe for each row execute function check_book_recipe();

alter table book_recipe enable row level security;
alter table book_recipe force row level security;
create policy book_recipe_staff on book_recipe for all using (app_is_internal()) with check (app_is_internal());
create policy book_recipe_migrator on book_recipe for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select, insert, delete on book_recipe to printora_app;
grant update (factor) on book_recipe to printora_app;
