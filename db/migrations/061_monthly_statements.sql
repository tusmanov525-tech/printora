-- 061_monthly_statements — PO 02.12.2026: «Ha, shuni qil» (proposal: on the 1st each customer with Telegram gets a short
-- summary of the month that ended — debt at the start, books taken, paid, debt at the end — and a link to the full
-- statement (akt sverka); nothing goes to a customer with no orders, payments or debt; switched on in «Xabarlar», off at first).
--   * one setting row; one run row per month (never twice); the scheduled job gets the customers' chats through a function.

create table monthly_statement_settings (
  id          int primary key default 1 check (id = 1),
  is_enabled  boolean not null default false,
  updated_by  uuid,                 -- plain uuid: the test database empties users with CASCADE
  updated_at  timestamptz not null default now()
);
insert into monthly_statement_settings(id) values (1);

create table monthly_statement_runs (
  month       date not null check (extract(day from month) = 1),
  is_test     boolean not null,
  recipients  int not null default 0,
  failed      int not null default 0,
  created_at  timestamptz not null default now(),
  primary key (month, is_test)
);

alter table monthly_statement_settings enable row level security;
alter table monthly_statement_settings force row level security;
alter table monthly_statement_runs enable row level security;
alter table monthly_statement_runs force row level security;
create policy monthly_statement_settings_select on monthly_statement_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy monthly_statement_settings_update on monthly_statement_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy monthly_statement_settings_migrator on monthly_statement_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy monthly_statement_runs_select on monthly_statement_runs for select using (app_is_internal() or current_user = 'printora_migrator');
create policy monthly_statement_runs_migrator on monthly_statement_runs for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on monthly_statement_settings, monthly_statement_runs to printora_app;
grant update (is_enabled, updated_by, updated_at) on monthly_statement_settings to printora_app;

-- the scheduled job: starts the month once (when switched on) and returns the customers' chats and an Owner to read as
create function monthly_statement_start(p_month date, p_is_test boolean)
  returns table(owner_id uuid, org_id uuid, org_name text, chat_id bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare started boolean; ow uuid;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  if not coalesce((select is_enabled from monthly_statement_settings where id = 1), false) then return; end if;
  select r.user_id into ow from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
   where p.is_owner and u.status = 'ACTIVE' and u.is_test = p_is_test limit 1;
  if ow is null then return; end if;
  insert into monthly_statement_runs(month, is_test) values (p_month, p_is_test) on conflict do nothing returning true into started;
  if started is null then return; end if;   -- already sent this month
  return query
    select ow, g.id, g.name, l.chat_id from organizations g join telegram_links l on l.org_id = g.id
     where g.is_test = p_is_test and g.status = 'ACTIVE';
end $$;
create function monthly_statement_finish(p_month date, p_is_test boolean, p_recipients int, p_failed int) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  update monthly_statement_runs set recipients = p_recipients, failed = p_failed where month = p_month and is_test = p_is_test;
end $$;
revoke all on function monthly_statement_start(date, boolean) from public;
revoke all on function monthly_statement_finish(date, boolean, int, int) from public;
grant execute on function monthly_statement_start(date, boolean), monthly_statement_finish(date, boolean, int, int) to printora_app;
