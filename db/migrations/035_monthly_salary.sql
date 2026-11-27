-- 035_monthly_salary — PO decision 27.11.2026: staff with a fixed monthly salary exist («Ha, bor»), and the salary is
-- counted on the 1st of each month for the whole month («Ha, 1-sanada»), so an advance can be paid mid-month.
--   * monthly_salaries: the current amount per person (0 / no row = piece work only); set by those who manage pay;
--   * salary_accruals: one record per person and month (counted on the 1st by the scheduler, or right away when the
--     amount is first set); a wrong one is voided with a reason and may be written again by hand (e.g. half a month);
--   * what is owed = piece work (030) + monthly salary − payments; voiding never leaves paid > earned.

create table monthly_salaries (
  user_id       uuid primary key references users(id),
  amount_tiyin  bigint not null check (amount_tiyin >= 0 and amount_tiyin <= 100000000000),
  is_test       boolean not null,
  updated_by    uuid references users(id),
  updated_at    timestamptz not null default now()
);

create table salary_accruals (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references users(id),
  month         date not null check (extract(day from month) = 1),
  amount_tiyin  bigint not null check (amount_tiyin > 0 and amount_tiyin <= 100000000000),
  note          text check (note is null or length(note) <= 500),
  is_test       boolean not null,
  created_by    uuid references users(id),   -- null: counted by the scheduler
  created_at    timestamptz not null default now(),
  voided_at     timestamptz,
  voided_by     uuid references users(id),
  void_reason   text,
  constraint salary_accruals_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500), false))
);
create unique index salary_accruals_one_per_month on salary_accruals(user_id, month, is_test) where voided_at is null;
create index salary_accruals_user_idx on salary_accruals(user_id, is_test) where voided_at is null;

alter table monthly_salaries enable row level security;
alter table monthly_salaries force row level security;
alter table salary_accruals enable row level security;
alter table salary_accruals force row level security;
create policy monthly_salaries_staff on monthly_salaries for all using (app_is_internal()) with check (app_is_internal());
create policy salary_accruals_select on salary_accruals for select using (app_is_internal() or current_user = 'printora_migrator');
create policy salary_accruals_insert on salary_accruals for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy salary_accruals_update on salary_accruals for update using (app_is_internal()) with check (app_is_internal());
grant select, insert, update on monthly_salaries to printora_app;
grant select, insert on salary_accruals to printora_app;
grant update (voided_at, voided_by, void_reason) on salary_accruals to printora_app;

-- owed now: piece work + monthly salary − payments (active records)
create or replace function salary_owed(p_user uuid, p_is_test boolean) returns bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select (coalesce((select sum(amount_tiyin) from production_work where worker_id = p_user and is_test = p_is_test and voided_at is null), 0)
        + coalesce((select sum(amount_tiyin) from salary_accruals where user_id = p_user and is_test = p_is_test and voided_at is null), 0)
        - coalesce((select sum(amount_tiyin) from salary_payments where user_id = p_user and is_test = p_is_test and voided_at is null), 0))::bigint
$$;

-- a new accrual: staff only, never created voided; voiding: once, by the current user, never leaving paid > earned
create function check_salary_accrual() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
      raise exception 'an accrual cannot be created already voided';
    end if;
    if not exists (select 1 from internal_roles where user_id = new.user_id) then
      raise exception 'the person must be PRINTORA staff' using errcode = 'check_violation', constraint = 'salary_accruals_staff_only';
    end if;
    return new;
  end if;
  if old.voided_at is not null then raise exception 'accrual % is already voided', old.id; end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'accrual % must be voided in the name of the current user', old.id;
  end if;
  if (new.user_id, new.month, new.amount_tiyin, new.is_test) is distinct from (old.user_id, old.month, old.amount_tiyin, old.is_test) then
    raise exception 'accrual % cannot be edited — void it with a reason', old.id;
  end if;
  perform 1 from users where id = old.user_id for update;
  if salary_owed(old.user_id, old.is_test) - old.amount_tiyin < 0 then
    raise exception 'voiding would make the paid salary larger than earned' using errcode = 'check_violation', constraint = 'salary_accruals_void_paid';
  end if;
  return new;
end $$;
revoke all on function check_salary_accrual() from public;
create trigger salary_accruals_check before insert or update on salary_accruals for each row execute function check_salary_accrual();

-- the scheduler (every hour; does something only once a month per person): the month's salary for everyone who has one
create function salary_accrue(p_month date) returns int
  language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  insert into salary_accruals(user_id, month, amount_tiyin, note, is_test)
    select s.user_id, date_trunc('month', p_month)::date, s.amount_tiyin, null, s.is_test
      from monthly_salaries s join users u on u.id = s.user_id
     where s.amount_tiyin > 0 and u.status = 'ACTIVE' and exists (select 1 from internal_roles r where r.user_id = s.user_id)
       and not exists (select 1 from salary_accruals a where a.user_id = s.user_id and a.month = date_trunc('month', p_month)::date and a.is_test = s.is_test)
    on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function salary_accrue(date) from public;
grant execute on function salary_accrue(date) to printora_app;
