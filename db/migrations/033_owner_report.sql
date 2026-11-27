-- 033_owner_report — PO decision 27.11.2026: «Owner har har kuni ertalab yoki kechqurunga umumiy holat bo'yicha bot orqali
-- HISOBOT berib turuvchi qilishimiz kerak.» + time: «Ha, 21:00».
--   * one setting: switched on, the hour (06:00 … 22:00, whole hours — the host's scheduler runs hourly); default 21:00;
--   * once a day: the scheduler starts the run (never twice the same day) and gets the Owners' linked Telegram chats;
--   * the report itself is read with the Owner's own rights (the app), so nothing new is opened to the scheduler.

create table owner_report_settings (
  id          int primary key default 1 check (id = 1),
  is_enabled  boolean not null default true,
  send_time   time not null default '21:00'
    check (send_time between '06:00' and '22:00' and extract(minute from send_time) = 0 and extract(second from send_time) = 0),
  updated_by  uuid,            -- who changed it (also in the audit log); no link to users, so the one row always stays
  updated_at  timestamptz not null default now()
);
insert into owner_report_settings(id) values (1);

create table owner_report_runs (
  run_date    date primary key,
  started_at  timestamptz not null default now(),
  recipients  int,
  failed      int
);

alter table owner_report_settings enable row level security;
alter table owner_report_settings force row level security;
alter table owner_report_runs enable row level security;
alter table owner_report_runs force row level security;
create policy owner_report_settings_select on owner_report_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy owner_report_settings_update on owner_report_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy owner_report_runs_select on owner_report_runs for select using (app_is_internal() or current_user = 'printora_migrator');
grant select on owner_report_settings, owner_report_runs to printora_app;
grant update (is_enabled, send_time, updated_by, updated_at) on owner_report_settings to printora_app;

-- Starts today's report: only if switched on, its hour has come (at most 3 hours ago) and it was not sent today.
-- Returns the Owners (active) with a linked staff Telegram chat.
create function owner_report_start(p_date date, p_time time) returns table(user_id uuid, chat_id bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; started boolean;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select is_enabled, send_time into s from owner_report_settings where id = 1;
  if not found or not s.is_enabled then return; end if;
  -- (time + interval wraps past midnight, so the window is measured as a difference)
  if p_time < s.send_time or p_time - s.send_time >= interval '3 hours' then return; end if;
  insert into owner_report_runs(run_date) values (p_date) on conflict do nothing returning true into started;
  if started is null then return; end if;  -- already sent today
  return query
    select r.user_id, l.chat_id
      from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
      join telegram_links l on l.user_id = r.user_id and l.org_id is null
     where p.is_owner and u.status = 'ACTIVE';
end $$;

create function owner_report_finish(p_date date, p_recipients int, p_failed int) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  update owner_report_runs set recipients = p_recipients, failed = p_failed where run_date = p_date;
end $$;

revoke all on function owner_report_start(date, time) from public;
revoke all on function owner_report_finish(date, int, int) from public;
grant execute on function owner_report_start(date, time), owner_report_finish(date, int, int) to printora_app;
create policy owner_report_runs_migrator on owner_report_runs for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy owner_report_settings_migrator on owner_report_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');

-- Fix of 021 found here: «send_time + 3 hours» wraps past midnight (21:00 + 3 h = 00:00), so customer messages set to
-- 21:00 or 22:00 were never sent. The same window, measured as a difference.
create or replace function telegram_cron_start(p_kind text, p_date date, p_time time) returns table(broadcast_id bigint, body text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; bid bigint;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select a.body, a.weekdays, a.send_time into m from telegram_auto_messages a where a.kind = p_kind and a.is_enabled;
  if not found or not (extract(isodow from p_date)::int = any(m.weekdays)) then return; end if;
  if p_time < m.send_time or p_time - m.send_time >= interval '3 hours' then return; end if;  -- not its time
  insert into telegram_broadcasts(kind, body, run_date) values (p_kind, m.body, p_date)
    on conflict (kind, run_date) where kind <> 'MANUAL' do nothing returning id into bid;
  if bid is null then return; end if;  -- already sent today
  return query select bid, m.body;
end $$;
