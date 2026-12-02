-- 065_finance_budgets — PO 02.12.2026: «Ha, shuni qil» (proposal: a monthly limit for each expense type in «Moliya»; the page
-- shows how much of it is spent; at 80% «Bugungi ishlar» and the Owner's Telegram report warn, above 100% in red).
--   * one row per expense type: the limit for a month (0 = no limit); a setting, the same in test and real mode (like the pay rates);
--   * the spending is counted from «Chiqim» (finance_entries), test and real apart; every change is in the audit log.
create table finance_budgets (
  category_id  uuid primary key references finance_categories(id),
  limit_tiyin  bigint not null check (limit_tiyin >= 0 and limit_tiyin <= 9000000000000000),
  updated_by   uuid,                 -- plain uuid: the test database empties users with CASCADE
  updated_at   timestamptz not null default now()
);
-- only expense types have a limit
create function check_finance_budget_kind() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select kind from finance_categories where id = new.category_id) is distinct from 'EXPENSE' then
    raise exception 'a budget is only for an expense type' using errcode = 'check_violation', constraint = 'finance_budgets_expense';
  end if;
  return new;
end $$;
revoke all on function check_finance_budget_kind() from public;
create trigger finance_budgets_kind before insert or update of category_id on finance_budgets for each row execute function check_finance_budget_kind();

alter table finance_budgets enable row level security;
alter table finance_budgets force row level security;
create policy finance_budgets_select on finance_budgets for select using (app_is_internal() or current_user = 'printora_migrator');
create policy finance_budgets_insert on finance_budgets for insert with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
create policy finance_budgets_update on finance_budgets for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
grant select, insert on finance_budgets to printora_app;
grant update (limit_tiyin, updated_by, updated_at) on finance_budgets to printora_app;
