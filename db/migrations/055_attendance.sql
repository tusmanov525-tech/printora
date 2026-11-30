-- 055_attendance — PO 30.11.2026: «Ha, shuni qil» (proposal: staff attendance — «Ishga keldim» / «Ketdim» in the Telegram bot
-- or in «Mening ishlarim»; a «Davomat» page with today and the month; the manager corrects a forgotten tap with a reason;
-- a line in the evening report).
--   * one row per staff member and day; the first tap of the day is the arrival, «Ketdim» the leaving (the last one counts);
--   * a correction keeps who made it and why (and the audit log);
--   * the setting: when the work day starts and how many minutes late still count as in time.

create table attendance_settings (
  id             int primary key default 1 check (id = 1),
  work_start     time not null default '09:00',
  grace_minutes  int not null default 10 check (grace_minutes between 0 and 120),
  updated_by     uuid,                 -- plain uuid: the test database empties users with CASCADE
  updated_at     timestamptz not null default now()
);
insert into attendance_settings(id) values (1);

create table attendance (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references users(id),
  work_date      date not null,
  check_in       timestamptz,
  check_out      timestamptz,
  source_in      text check (source_in in ('TELEGRAM', 'APP', 'MANUAL')),
  source_out     text check (source_out in ('TELEGRAM', 'APP', 'MANUAL')),
  corrected_by   uuid references users(id),
  correct_note   text check (correct_note is null or length(btrim(correct_note)) between 3 and 500),
  is_test        boolean not null,
  created_at     timestamptz not null default now(),
  unique (user_id, work_date),
  constraint attendance_out_after_in check (check_out is null or check_in is null or check_out >= check_in),
  constraint attendance_correction_reason check (corrected_by is null or correct_note is not null)
);
create index attendance_day_idx on attendance(is_test, work_date desc);

alter table attendance_settings enable row level security;
alter table attendance_settings force row level security;
alter table attendance enable row level security;
alter table attendance force row level security;
create policy attendance_settings_select on attendance_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy attendance_settings_update on attendance_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy attendance_settings_migrator on attendance_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy attendance_select on attendance for select using (app_is_internal() or current_user = 'printora_migrator');
create policy attendance_insert on attendance for insert with check (current_user = 'printora_migrator' or app_is_internal());
create policy attendance_update on attendance for update using (app_is_internal() or current_user = 'printora_migrator') with check (app_is_internal() or current_user = 'printora_migrator');
grant select on attendance_settings to printora_app;
grant update (work_start, grace_minutes, updated_by, updated_at) on attendance_settings to printora_app;
grant select, insert on attendance to printora_app;
grant update (check_in, check_out, source_in, source_out, corrected_by, correct_note) on attendance to printora_app;

-- the bot: a staff member's chat taps «Ishga keldim» / «Ketdim» (the bot runs without a signed-in user)
create function telegram_attendance(p_chat bigint, p_action text)
  returns table(result text, at_time text, full_name text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare u record; d date := (now() at time zone 'Asia/Tashkent')::date; r record;
begin
  select us.id, us.full_name, us.is_test into u
    from telegram_links l join users us on us.id = l.user_id
   where l.chat_id = p_chat and l.org_id is null and us.status = 'ACTIVE' and exists (select 1 from internal_roles ir where ir.user_id = us.id)
   limit 1;
  if not found then return query select 'not_staff'::text, null::text, null::text; return; end if;
  select * into r from attendance a where a.user_id = u.id and a.work_date = d for update;
  if p_action = 'IN' then
    if found and r.check_in is not null then
      return query select 'already_in'::text, to_char(r.check_in at time zone 'Asia/Tashkent', 'HH24:MI'), u.full_name; return;
    end if;
    insert into attendance(user_id, work_date, check_in, source_in, is_test) values (u.id, d, now(), 'TELEGRAM', u.is_test)
      on conflict (user_id, work_date) do update set check_in = now(), source_in = 'TELEGRAM';
    return query select 'in'::text, to_char(now() at time zone 'Asia/Tashkent', 'HH24:MI'), u.full_name; return;
  end if;
  if not found or r.check_in is null then return query select 'not_in'::text, null::text, u.full_name; return; end if;
  update attendance set check_out = now(), source_out = 'TELEGRAM' where id = r.id;
  return query select 'out'::text, to_char(now() at time zone 'Asia/Tashkent', 'HH24:MI'), u.full_name;
end $$;
revoke all on function telegram_attendance(bigint, text) from public;
grant execute on function telegram_attendance(bigint, text) to printora_app;
