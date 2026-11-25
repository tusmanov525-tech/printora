-- 030_production_pay — pay for production work (PO decision 25.11.2026: «Yangi buyurtma keldi. Uni ishlab chiqarish uchun
-- xodim biriktirish kerak... qancha oylik to'lashni ham hal qilamiz.» + «Biz hozirgi kunda har bir jarayon uchun ish haqi
-- to'laymiz... 1 betni nashr qilish, muqova nashr qilish, Kitobni muqovalash, muqovalangan kitobni kesish... bu jarayonni
-- ba'zi xollarda har xil ishchi qilishi mumkin.» + his production sheet: «Ishlab chiqarish bo'limi boshlig'i», «Tipografiya
-- rahbari» get a share too).
--   * four stages of a book line: PRINT (pages), COVER, BIND (termokley), CUT — each may be done by a different worker;
--   * rates per stage and format (A4 / A5), set by PRINTORA: PRINT per page, the others per copy;
--   * two shares per page for the production head (HEAD) and the typography head (TYPO), paid to a person PRINTORA
--     chooses; they are earned together with the PRINT stage;
--   * an amount is fixed when the stage is marked done (rate × pages × copies or rate × copies) — a later rate change does
--     not touch it; a wrong record is voided with a reason, never edited or deleted;
--   * salary payments go to «Moliya» as an expense («Ish haqi»); owed = earned − paid, per person;
--   * test and real data never mix; staff only; rights payroll.view / payroll.manage (Owner by default).

alter table staff_positions drop constraint staff_positions_permissions_check;
alter table staff_positions add constraint staff_positions_permissions_check check (permissions <@ array[
  'dashboard.view', 'orders.view', 'orders.manage', 'production.view', 'production.manage', 'books.view', 'books.manage',
  'customers.view', 'customers.register', 'payments.manage', 'debts.view', 'reports.view', 'prices.view', 'prices.manage',
  'messages.manage', 'finance.view', 'finance.manage', 'warehouse.view', 'warehouse.manage', 'payroll.view', 'payroll.manage']);

create table pay_rates (
  stage              text not null check (stage in ('PRINT', 'COVER', 'BIND', 'CUT', 'HEAD', 'TYPO')),
  format_code        text not null check (format_code in ('A4', 'A5')),
  rate_tiyin         bigint not null default 0 check (rate_tiyin between 0 and 100000000),
  recipient_user_id  uuid references users(id),        -- HEAD / TYPO: who gets the share
  updated_by         uuid references users(id),
  updated_at         timestamptz not null default now(),
  primary key (stage, format_code),
  constraint pay_rates_recipient_shares_only check (recipient_user_id is null or stage in ('HEAD', 'TYPO'))
);
-- the shares the PO's sheet shows: 2 so'm (head) and 5 so'm (typography) a page; the stage rates PRINTORA enters
insert into pay_rates(stage, format_code, rate_tiyin) values
  ('PRINT', 'A4', 0), ('COVER', 'A4', 0), ('BIND', 'A4', 0), ('CUT', 'A4', 0), ('HEAD', 'A4', 200), ('TYPO', 'A4', 500),
  ('PRINT', 'A5', 0), ('COVER', 'A5', 0), ('BIND', 'A5', 0), ('CUT', 'A5', 0), ('HEAD', 'A5', 200), ('TYPO', 'A5', 500);

create table production_work (
  id             bigint generated always as identity primary key,
  order_item_id  uuid not null references order_items(id),
  order_id       uuid not null references orders(id),
  stage          text not null check (stage in ('PRINT', 'COVER', 'BIND', 'CUT', 'HEAD', 'TYPO')),
  worker_id      uuid not null references users(id),
  format_code    text not null check (format_code in ('A4', 'A5')),
  pages          int not null check (pages >= 0),
  copies         int not null check (copies > 0),
  rate_tiyin     bigint not null check (rate_tiyin >= 0),
  amount_tiyin   bigint not null check (amount_tiyin >= 0),
  work_date      date not null,
  is_test        boolean not null,
  created_by     uuid not null references users(id),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references users(id),
  void_reason    text,
  constraint production_work_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);
create unique index production_work_one_active on production_work(order_item_id, stage) where voided_at is null;
create index production_work_worker_idx on production_work(worker_id, is_test, work_date) where voided_at is null;

create table salary_payments (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references users(id),
  amount_tiyin      bigint not null check (amount_tiyin > 0 and amount_tiyin <= 9000000000000000),
  pay_date          date not null,
  finance_entry_id  bigint not null references finance_entries(id),
  note              text check (note is null or length(note) <= 500),
  is_test           boolean not null,
  created_by        uuid not null references users(id),
  created_at        timestamptz not null default now(),
  voided_at         timestamptz,
  voided_by         uuid references users(id),
  void_reason       text,
  constraint salary_payments_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);

alter table pay_rates enable row level security;
alter table pay_rates force row level security;
alter table production_work enable row level security;
alter table production_work force row level security;
alter table salary_payments enable row level security;
alter table salary_payments force row level security;
create policy pay_rates_staff on pay_rates for all using (app_is_internal()) with check (app_is_internal());
create policy pay_rates_migrator on pay_rates for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy production_work_select on production_work for select using (app_is_internal() or current_user = 'printora_migrator');
create policy production_work_insert on production_work for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy production_work_update on production_work for update using (app_is_internal()) with check (app_is_internal());
create policy salary_payments_select on salary_payments for select using (app_is_internal() or current_user = 'printora_migrator');
create policy salary_payments_insert on salary_payments for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy salary_payments_update on salary_payments for update using (app_is_internal()) with check (app_is_internal());
grant select on pay_rates to printora_app;
grant update (rate_tiyin, recipient_user_id, updated_by, updated_at) on pay_rates to printora_app;
grant select, insert on production_work to printora_app;
grant update (voided_at, voided_by, void_reason) on production_work to printora_app;
grant select, insert on salary_payments to printora_app;
grant update (voided_at, voided_by, void_reason) on salary_payments to printora_app;

-- what a person is owed now: earned − paid (active records)
create function salary_owed(p_user uuid, p_is_test boolean) returns bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select (coalesce((select sum(amount_tiyin) from production_work where worker_id = p_user and is_test = p_is_test and voided_at is null), 0)
        - coalesce((select sum(amount_tiyin) from salary_payments where user_id = p_user and is_test = p_is_test and voided_at is null), 0))::bigint
$$;
revoke all on function salary_owed(uuid, boolean) from public;
grant execute on function salary_owed(uuid, boolean) to printora_app;

-- a new work record: test/real as the order; its worker must be PRINTORA staff
create function check_production_work() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'a work record cannot be created already voided';
  end if;
  if not exists (select 1 from internal_roles where user_id = new.worker_id) then
    raise exception 'the worker must be PRINTORA staff' using errcode = 'check_violation', constraint = 'production_work_staff_only';
  end if;
  if (select g.is_test from orders o join organizations g on g.id = o.org_id where o.id = new.order_id) is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'production_work_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_production_work() from public;
create trigger production_work_check before insert on production_work for each row execute function check_production_work();

-- a salary payment is never larger than what is owed (the person's rows are locked through the users row)
create function check_salary_payment() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'a payment cannot be created already voided';
  end if;
  perform 1 from users where id = new.user_id for update;
  if new.amount_tiyin > salary_owed(new.user_id, new.is_test) then
    raise exception 'payment is larger than what is owed' using errcode = 'check_violation', constraint = 'salary_payments_not_above_owed';
  end if;
  return new;
end $$;
revoke all on function check_salary_payment() from public;
create trigger salary_payments_check before insert on salary_payments for each row execute function check_salary_payment();

-- records are immutable except for being voided once, by the current user; voiding work must not leave paid > earned
create function check_pay_void() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare who uuid; amt bigint;
begin
  if old.voided_at is not null then raise exception 'record % is already voided', old.id; end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'record % must be voided in the name of the current user', old.id;
  end if;
  if tg_table_name = 'production_work' then
    if (new.order_item_id, new.stage, new.worker_id, new.amount_tiyin, new.rate_tiyin, new.pages, new.copies, new.work_date)
       is distinct from (old.order_item_id, old.stage, old.worker_id, old.amount_tiyin, old.rate_tiyin, old.pages, old.copies, old.work_date) then
      raise exception 'work record % cannot be edited — void it with a reason', old.id;
    end if;
    perform 1 from users where id = old.worker_id for update;
    if salary_owed(old.worker_id, old.is_test) - old.amount_tiyin < 0 then
      raise exception 'voiding would make the paid salary larger than earned' using errcode = 'check_violation', constraint = 'production_work_void_paid';
    end if;
  else
    if (new.user_id, new.amount_tiyin, new.pay_date, new.finance_entry_id) is distinct from (old.user_id, old.amount_tiyin, old.pay_date, old.finance_entry_id) then
      raise exception 'payment % cannot be edited — void it with a reason', old.id;
    end if;
  end if;
  return new;
end $$;
revoke all on function check_pay_void() from public;
create trigger production_work_check_update before update on production_work for each row execute function check_pay_void();
create trigger salary_payments_check_update before update on salary_payments for each row execute function check_pay_void();
