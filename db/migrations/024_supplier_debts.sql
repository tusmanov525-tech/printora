-- 024_supplier_debts — PRINTORA's own debts to suppliers (PO decision 18.11.2026: «Maxsulotni summasi bilan yozishim
-- shart. Summani moliyaga chiqim qilib qo'yishi kerak agar belgi qo'ysam. Agar belgi qo'ymasam, mening majburiyatlarim
-- ya'ni qarzlarimga qo'shishi kerak. Demak, ombor bo'limi ichida Printora qarzlari bo'limi ochilishi kerak.»).
--   * suppliers (yetkazib beruvchilar) are a list: name, phone, note;
--   * a material arrival always has a price (checked in the app); paid now → a «Moliya» expense (022, as before);
--     not paid → ON CREDIT: it becomes PRINTORA's debt to that supplier;
--   * paying a debt (fully or in part) is a «Moliya» expense too, linked to the payment; a payment can never be larger
--     than the debt, and voiding an arrival on credit can never leave the debt below zero (both checked under a lock);
--   * debt = arrivals on credit − payments (active records only); test and real data never mix; nothing is deleted.

create table wh_suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 2 and 120),
  phone       text check (phone is null or length(phone) <= 30),
  note        text check (note is null or length(note) <= 300),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index wh_suppliers_name_uniq on wh_suppliers(lower(btrim(name)));

alter table wh_moves add column supplier_id uuid references wh_suppliers(id);
alter table wh_moves add column on_credit boolean not null default false;
alter table wh_moves add constraint wh_moves_credit_shape check (
  not on_credit or (kind = 'IN' and cost_tiyin is not null and supplier_id is not null and finance_entry_id is null));
alter table wh_moves add constraint wh_moves_supplier_in_only check (supplier_id is null or kind = 'IN');

create table wh_supplier_payments (
  id                bigint generated always as identity primary key,
  supplier_id       uuid not null references wh_suppliers(id),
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
  constraint wh_supplier_payments_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);
create index wh_supplier_payments_idx on wh_supplier_payments(supplier_id, is_test) where voided_at is null;

alter table wh_suppliers enable row level security;
alter table wh_suppliers force row level security;
alter table wh_supplier_payments enable row level security;
alter table wh_supplier_payments force row level security;
create policy wh_suppliers_staff on wh_suppliers for all using (app_is_internal()) with check (app_is_internal());
create policy wh_suppliers_migrator on wh_suppliers for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy wh_supplier_payments_select on wh_supplier_payments for select using (app_is_internal() or current_user = 'printora_migrator');
create policy wh_supplier_payments_insert on wh_supplier_payments for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy wh_supplier_payments_update on wh_supplier_payments for update using (app_is_internal()) with check (app_is_internal());
grant select, insert on wh_suppliers to printora_app;
grant update (name, phone, note, is_active) on wh_suppliers to printora_app;
grant select, insert on wh_supplier_payments to printora_app;
grant update (voided_at, voided_by, void_reason) on wh_supplier_payments to printora_app;

-- what PRINTORA owes this supplier now
create function wh_supplier_debt(p_supplier uuid, p_is_test boolean) returns bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select (coalesce((select sum(cost_tiyin) from wh_moves where supplier_id = p_supplier and on_credit and is_test = p_is_test and voided_at is null), 0)
        - coalesce((select sum(amount_tiyin) from wh_supplier_payments where supplier_id = p_supplier and is_test = p_is_test and voided_at is null), 0))::bigint
$$;
revoke all on function wh_supplier_debt(uuid, boolean) from public;
grant execute on function wh_supplier_debt(uuid, boolean) to printora_app;

-- a payment: not voided at birth, not in the future, test/real as its author, never larger than the debt
create function check_wh_supplier_payment_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare author_test boolean;
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'a payment cannot be created already voided';
  end if;
  if new.pay_date > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'payment date is in the future' using errcode = 'check_violation', constraint = 'wh_supplier_payments_not_future';
  end if;
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'wh_supplier_payments_test_data_separation';
  end if;
  perform 1 from wh_suppliers where id = new.supplier_id for update;
  if new.amount_tiyin > wh_supplier_debt(new.supplier_id, new.is_test) then
    raise exception 'payment is larger than the debt' using errcode = 'check_violation', constraint = 'wh_supplier_payments_not_above_debt';
  end if;
  return new;
end $$;
revoke all on function check_wh_supplier_payment_insert() from public;
create trigger wh_supplier_payments_check_insert before insert on wh_supplier_payments for each row execute function check_wh_supplier_payment_insert();

create function check_wh_supplier_payment_update() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'payment % is already voided', old.id; end if;
  if (new.supplier_id, new.amount_tiyin, new.pay_date, new.finance_entry_id, new.note, new.is_test, new.created_by, new.created_at)
     is distinct from (old.supplier_id, old.amount_tiyin, old.pay_date, old.finance_entry_id, old.note, old.is_test, old.created_by, old.created_at) then
    raise exception 'payment % cannot be edited — void it with a reason', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'payment % must be voided in the name of the current user', old.id;
  end if;
  return new;
end $$;
create trigger wh_supplier_payments_check_update before update on wh_supplier_payments for each row execute function check_wh_supplier_payment_update();

-- voiding an arrival on credit must not leave the debt below zero (pay-backs would be "more than owed")
create or replace function check_wh_move_update() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare stock numeric; effect numeric;
begin
  if old.voided_at is not null then raise exception 'movement % is already voided', old.id; end if;
  if (new.item_id, new.kind, new.qty, new.counted, new.cost_tiyin, new.supplier, new.supplier_id, new.on_credit, new.order_id, new.finance_entry_id, new.move_date, new.note, new.is_test, new.created_by, new.created_at)
     is distinct from (old.item_id, old.kind, old.qty, old.counted, old.cost_tiyin, old.supplier, old.supplier_id, old.on_credit, old.order_id, old.finance_entry_id, old.move_date, old.note, old.is_test, old.created_by, old.created_at) then
    raise exception 'movement % cannot be edited — void it with a reason and enter a new one', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'movement % must be voided in the name of the current user', old.id;
  end if;
  perform 1 from wh_items where id = old.item_id for update;
  stock := wh_stock(old.item_id, old.is_test);
  effect := case old.kind when 'IN' then old.qty when 'OUT' then -old.qty else old.qty end;
  if stock - effect < 0 then
    raise exception 'voiding would leave the stock below zero' using errcode = 'check_violation', constraint = 'wh_moves_void_below_zero';
  end if;
  if old.on_credit then
    perform 1 from wh_suppliers where id = old.supplier_id for update;
    if wh_supplier_debt(old.supplier_id, old.is_test) - old.cost_tiyin < 0 then
      raise exception 'voiding would leave the supplier debt below zero' using errcode = 'check_violation', constraint = 'wh_moves_void_debt_below_zero';
    end if;
  end if;
  return new;
end $$;
