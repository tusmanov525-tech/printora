-- 063_brands — PO 02.12.2026: «Bitta kitobdan bir necha mijoz foydalanishi mumkin. Ya'ni 1 ta brendning bir nechta filiali bor.
-- Lekin biz hozir har bir filialni bitta mijoz deb qabul qilamiz va har biri bilan alohida hisob kitob yuritamiz.» → «Ha, brend qilib».
-- Branches (customers) can be grouped under a brand. Accounts stay per branch; a book attached to one branch is seen and ordered
-- by every branch of the same brand.
create table brands (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> '' and length(name) <= 200),
  is_test     boolean not null,
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now()
);
create unique index brands_name_uq on brands(is_test, lower(btrim(name)));
alter table brands enable row level security;
alter table brands force row level security;
create policy brands_select on brands for select using (app_is_internal() or current_user = 'printora_migrator');
create policy brands_insert on brands for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
grant select, insert on brands to printora_app;

alter table organizations add column brand_id uuid references brands(id);
create index organizations_brand_idx on organizations(brand_id) where brand_id is not null;
grant update (brand_id) on organizations to printora_app;

-- a branch and its brand are both test or both real (008)
create function check_org_brand() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.brand_id is not null and (select is_test from brands where id = new.brand_id) is distinct from new.is_test then
    raise exception 'brand and organisation differ in is_test' using errcode = 'check_violation', constraint = 'organizations_brand_test';
  end if;
  return new;
end $$;
revoke all on function check_org_brand() from public;
create trigger organizations_brand before insert or update of brand_id, is_test on organizations for each row execute function check_org_brand();

-- may this customer see / order a book owned by p_owner? (null = PRINTORA catalogue; the owner; or a branch of the owner's brand)
create function book_visible_to(p_owner uuid, p_org uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select p_owner is null or p_owner = p_org
      or exists (select 1 from organizations a join organizations b on b.brand_id = a.brand_id where a.id = p_owner and b.id = p_org);
$$;
revoke all on function book_visible_to(uuid, uuid) from public;
grant execute on function book_visible_to(uuid, uuid) to printora_app;

drop policy books_select on books;
create policy books_select on books for select using (
  app_is_internal() or (app_zone() = 'workspace' and book_visible_to(org_id, app_org_id())));

create or replace function check_order_item_book_owner() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare owner uuid;
begin
  select org_id into owner from books where id = new.book_id;
  if not book_visible_to(owner, new.org_id) then
    raise exception 'book % belongs to another organisation', new.book_id
      using errcode = 'check_violation', constraint = 'order_items_book_owner';
  end if;
  return new;
end $$;
