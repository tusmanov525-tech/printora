-- 034_backup — PO decision 27.11.2026: «Dasturga Back Up olib turadigan joyini qo'shishimiz kerak.» + «Ha, A variant»
-- (every night an encrypted backup file goes to the Owner's own Telegram; the Owner can also download one any time).
--   * once a night the scheduler starts the run (never twice the same night) and gets the Owners' linked Telegram chats;
--   * the data is read with the Owner's own rights (the app); the file is encrypted with the backup password;
--   * login codes and sessions are never in a backup.

create table backup_runs (
  run_date    date primary key,
  started_at  timestamptz not null default now(),
  recipients  int,
  failed      int,
  size_bytes  int
);
alter table backup_runs enable row level security;
alter table backup_runs force row level security;
create policy backup_runs_select on backup_runs for select using (app_is_internal() or current_user = 'printora_migrator');
create policy backup_runs_migrator on backup_runs for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on backup_runs to printora_app;

create function backup_start(p_date date) returns table(user_id uuid, chat_id bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare started boolean;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  insert into backup_runs(run_date) values (p_date) on conflict do nothing returning true into started;
  if started is null then return; end if;  -- already done tonight
  return query
    select r.user_id, l.chat_id
      from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
      left join telegram_links l on l.user_id = r.user_id and l.org_id is null
     where p.is_owner and u.status = 'ACTIVE';
end $$;

create function backup_finish(p_date date, p_recipients int, p_failed int, p_size int) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  update backup_runs set recipients = p_recipients, failed = p_failed, size_bytes = p_size where run_date = p_date;
end $$;

revoke all on function backup_start(date) from public;
revoke all on function backup_finish(date, int, int, int) from public;
grant execute on function backup_start(date), backup_finish(date, int, int, int) to printora_app;
