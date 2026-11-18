-- 022_finance — «Moliya» section (PO decision 18.11.2026: «moliya bo'limi qurushimiz kerak. U yerda kirim, chiqim,
-- kassa bo'limchalari bo'ladi» → plan accepted: «Menga ma’qul»).
--   * three cash boxes (kassa): cash, bank account, card — each shows what is in it now;
--   * income (kirim): customer payments (009) count automatically, by their payment method; other income by hand;
--   * expenses (chiqim): amount, date, category, which box it was paid from, note;
--   * transfers between boxes (e.g. cash handed in to the bank) and a one-time starting balance per box;
--   * nothing is deleted or edited: a wrong entry is VOIDED with a reason (like payments, 009);
--   * test and real data never mix (is_test set by the server, checked against the author);
--   * only PRINTORA staff (RLS); in the app only positions with the new rights finance.view / finance.manage —
--     by default only the Owner (positions get no new rights automatically).
-- Amounts in integer tiyin, UZS (D-61).

-- 1) new rights for positions (the CHECK of 018 lists every allowed right)
alter table staff_positions drop constraint staff_positions_permissions_check;
alter table staff_positions add constraint staff_positions_permissions_check check (permissions <@ array[
  'dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'books.view', 'books.manage',
  'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage',
  'messages.manage', 'finance.view', 'finance.manage']);

-- 2) cash boxes — fixed list; customer payments land in the box of their method
create table finance_accounts (
  code            text primary key check (code in ('CASH', 'BANK', 'CARD')),
  name            text not null,
  payment_method  text unique check (payment_method in ('CASH', 'BANK_TRANSFER', 'CARD')),
  sort            int not null
);
insert into finance_accounts(code, name, payment_method, sort) values
  ('CASH', 'Naqd pul', 'CASH', 1), ('BANK', 'Bank hisobi', 'BANK_TRANSFER', 2), ('CARD', 'Karta', 'CARD', 3);

-- 3) categories of income and expenses — the admin adds and hides them (never deletes: old entries keep them)
create table finance_categories (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('INCOME', 'EXPENSE')),
  name        text not null check (length(btrim(name)) between 2 and 60),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index finance_categories_name_uniq on finance_categories(kind, lower(btrim(name)));
insert into finance_categories(kind, name) values
  ('EXPENSE', 'Qog‘oz'), ('EXPENSE', 'Bo‘yoq va kartrij'), ('EXPENSE', 'Ijara'), ('EXPENSE', 'Ish haqi'),
  ('EXPENSE', 'Kommunal to‘lovlar'), ('EXPENSE', 'Transport va yetkazish'), ('EXPENSE', 'Soliq'), ('EXPENSE', 'Boshqa xarajat'),
  ('INCOME', 'Boshqa tushum');

-- 4) entries
create table finance_entries (
  id             bigint generated always as identity primary key,
  kind           text not null check (kind in ('INCOME', 'EXPENSE', 'TRANSFER', 'OPENING')),
  account        text not null references finance_accounts(code),      -- for TRANSFER: from
  to_account     text references finance_accounts(code),               -- TRANSFER only: to
  category_id    uuid references finance_categories(id),               -- INCOME / EXPENSE only
  amount_tiyin   bigint not null check (amount_tiyin > 0 and amount_tiyin <= 9000000000000000),
  entry_date     date not null,
  note           text check (note is null or length(note) <= 500),
  is_test        boolean not null,
  created_by     uuid not null references users(id),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references users(id),
  void_reason    text,
  constraint finance_entries_shape check (
    (kind in ('INCOME', 'EXPENSE') and category_id is not null and to_account is null)
    or (kind = 'TRANSFER' and category_id is null and to_account is not null and to_account <> account)
    or (kind = 'OPENING' and category_id is null and to_account is null)),
  constraint finance_entries_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);
create index finance_entries_date_idx on finance_entries(is_test, entry_date desc) where voided_at is null;
-- one active starting balance per box
create unique index finance_entries_one_opening on finance_entries(account, is_test) where kind = 'OPENING' and voided_at is null;

alter table finance_accounts enable row level security;
alter table finance_accounts force row level security;
alter table finance_categories enable row level security;
alter table finance_categories force row level security;
alter table finance_entries enable row level security;
alter table finance_entries force row level security;

create policy finance_accounts_select on finance_accounts for select using (app_is_internal() or current_user = 'printora_migrator');
create policy finance_categories_staff on finance_categories for all using (app_is_internal()) with check (app_is_internal());
create policy finance_categories_migrator on finance_categories for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy finance_entries_select on finance_entries for select using (app_is_internal() or current_user = 'printora_migrator');
create policy finance_entries_insert on finance_entries for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy finance_entries_update on finance_entries for update using (app_is_internal()) with check (app_is_internal());

grant select on finance_accounts to printora_app;
grant select, insert on finance_categories to printora_app;
grant update (name, is_active) on finance_categories to printora_app;
grant select, insert on finance_entries to printora_app;
grant update (voided_at, voided_by, void_reason) on finance_entries to printora_app;

-- rules for a new entry: not voided at birth; category of the right kind; not dated in the future;
-- test/real the same as its author
create function check_finance_entry_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare ck text; author_test boolean;
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'an entry cannot be created already voided';
  end if;
  if new.category_id is not null then
    select kind into ck from finance_categories where id = new.category_id;
    if ck is distinct from new.kind then
      raise exception 'category does not match the entry kind' using errcode = 'check_violation', constraint = 'finance_entries_category_kind';
    end if;
  end if;
  if new.entry_date > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'entry date is in the future' using errcode = 'check_violation', constraint = 'finance_entries_not_future';
  end if;
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'finance_entries_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_finance_entry_insert() from public;
create trigger finance_entries_check_insert before insert on finance_entries
  for each row execute function check_finance_entry_insert();

-- an entry is immutable except for being voided once, in the name of the current user
create function check_finance_entry_update() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'entry % is already voided', old.id; end if;
  if (new.kind, new.account, new.to_account, new.category_id, new.amount_tiyin, new.entry_date, new.note, new.is_test, new.created_by, new.created_at)
     is distinct from (old.kind, old.account, old.to_account, old.category_id, old.amount_tiyin, old.entry_date, old.note, old.is_test, old.created_by, old.created_at) then
    raise exception 'entry % cannot be edited — void it with a reason and enter a new one', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'entry % must be voided in the name of the current user', old.id;
  end if;
  return new;
end $$;
create trigger finance_entries_check_update before update on finance_entries
  for each row execute function check_finance_entry_update();

-- categories are never deleted (no DELETE grant); a category's kind never changes
create function check_finance_category_update() returns trigger language plpgsql as $$
begin
  if new.kind is distinct from old.kind then raise exception 'category kind cannot change'; end if;
  return new;
end $$;
create trigger finance_categories_check_update before update on finance_categories
  for each row execute function check_finance_category_update();
