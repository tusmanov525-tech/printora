-- 069_sales_targets — PO 02.12.2026: «Ha, shuni qil» (proposal: a sales target for each month; the dashboard shows how much
-- is sold and how much a day is still needed, the pace to the month's end, last month to the same day; the Owner's
-- Telegram report too; the months' results kept; only those who see the reports).
--   * one row per month (its 1st day): the target (0 = none); a setting, the same in test and real mode (like
--     finance_budgets); the sales are counted from confirmed orders as in «Hisobotlar», test and real apart; audited.
create table sales_targets (
  month         date primary key check (extract(day from month) = 1),
  target_tiyin  bigint not null check (target_tiyin >= 0 and target_tiyin <= 9000000000000000),
  updated_by    uuid,                 -- plain uuid: the test database empties users with CASCADE
  updated_at    timestamptz not null default now()
);
alter table sales_targets enable row level security;
alter table sales_targets force row level security;
create policy sales_targets_select on sales_targets for select using (app_is_internal() or current_user = 'printora_migrator');
create policy sales_targets_insert on sales_targets for insert with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
create policy sales_targets_update on sales_targets for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
grant select, insert on sales_targets to printora_app;
grant update (target_tiyin, updated_by, updated_at) on sales_targets to printora_app;
