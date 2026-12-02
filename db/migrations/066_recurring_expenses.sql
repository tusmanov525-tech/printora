-- 066_recurring_expenses — PO 02.12.2026: «Ha, shuni qil» (proposal: rent, utilities, internet, tax are written once with a sum
-- and a day of the month; on that day «Bugungi ishlar» and the Owner's Telegram report remind; one «To‘landi» button writes
-- the expense into «Moliya» — the sum can be changed; nothing is paid by itself; only those who manage «Moliya»).
--   * recurring_expenses: the list (a setting, the same in test and real mode, like finance_budgets); never deleted — stopped;
--   * finance_entries.recurring_id / recurring_month: which item and which month an expense paid; one live payment
--     per item, month and test/real (a voided one can be paid again). Existing entries are not touched (both columns null).
create table recurring_expenses (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 2 and 60),
  category_id   uuid not null references finance_categories(id),
  amount_tiyin  bigint not null check (amount_tiyin > 0 and amount_tiyin <= 9000000000000000),
  account       text not null references finance_accounts(code),
  day_of_month  smallint not null check (day_of_month between 1 and 31),
  starts_on     date not null,         -- the first month it is due (a new item does not nag about a day already gone)
  is_active     boolean not null default true,
  created_by    uuid,                  -- plain uuid: the test database empties users with CASCADE
  created_at    timestamptz not null default now(),
  updated_by    uuid,
  updated_at    timestamptz not null default now()
);
create unique index recurring_expenses_name on recurring_expenses(lower(btrim(name)));

-- only an expense type, and not «Ish haqi» (a salary says whom it was paid to — it goes through «Ish haqi»)
create function check_recurring_expense_kind() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare c record;
begin
  select kind, name into c from finance_categories where id = new.category_id;
  if c.kind is distinct from 'EXPENSE' or c.name = 'Ish haqi' then
    raise exception 'a recurring expense needs an expense type other than salary' using errcode = 'check_violation', constraint = 'recurring_expenses_kind';
  end if;
  return new;
end $$;
revoke all on function check_recurring_expense_kind() from public;
create trigger recurring_expenses_kind before insert or update of category_id on recurring_expenses
  for each row execute function check_recurring_expense_kind();

alter table recurring_expenses enable row level security;
alter table recurring_expenses force row level security;
create policy recurring_expenses_select on recurring_expenses for select using (app_is_internal() or current_user = 'printora_migrator');
create policy recurring_expenses_insert on recurring_expenses for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id() and updated_by = app_user_id()));
create policy recurring_expenses_update on recurring_expenses for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
grant select, insert on recurring_expenses to printora_app;
grant update (name, category_id, amount_tiyin, account, day_of_month, is_active, updated_by, updated_at) on recurring_expenses to printora_app;

-- the link from a payment to its item and month
alter table finance_entries add column recurring_id uuid references recurring_expenses(id);
alter table finance_entries add column recurring_month date;
alter table finance_entries add constraint finance_entries_recurring_shape check (
  (recurring_id is null and recurring_month is null)
  or (recurring_id is not null and recurring_month is not null and kind = 'EXPENSE' and extract(day from recurring_month) = 1));
create unique index finance_entries_recurring_once on finance_entries(recurring_id, recurring_month, is_test)
  where recurring_id is not null and voided_at is null;

-- the link is part of the immutable entry, like its other columns
create or replace function check_finance_entry_update() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'entry % is already voided', old.id; end if;
  if (new.kind, new.account, new.to_account, new.category_id, new.amount_tiyin, new.entry_date, new.note, new.is_test, new.created_by, new.created_at, new.recurring_id, new.recurring_month)
     is distinct from (old.kind, old.account, old.to_account, old.category_id, old.amount_tiyin, old.entry_date, old.note, old.is_test, old.created_by, old.created_at, old.recurring_id, old.recurring_month) then
    raise exception 'entry % cannot be edited — void it with a reason and enter a new one', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'entry % must be voided in the name of the current user', old.id;
  end if;
  return new;
end $$;
