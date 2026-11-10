-- 009_payments — step 4: recording customer payments and PRINTORA receivables (D-41, Kitob buyurtmalari v0.1).
-- PO decisions 09.11.2026:
--   * debt counts only orders from CONFIRMED on (CONFIRMED, PRINTING, READY, DELIVERED) — not NEW, not CANCELLED;
--   * a payment is linked to ONE order (no automatic spreading over other orders);
--   * a payment larger than the order's remaining amount is refused (no advances in v0.1);
--   * a wrong payment is never deleted or edited — it is VOIDED with a reason.
-- Local only (D-65/D-67): these are test records of payments, not real money (no payment gateway).
-- Amounts in integer tiyin, UZS (D-61).

create table payments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  order_id      uuid not null,
  amount_tiyin  bigint not null check (amount_tiyin > 0 and amount_tiyin <= 9000000000000000),
  method        text not null check (method in ('CASH', 'BANK_TRANSFER', 'CARD')),
  paid_on       date not null,
  note          text check (note is null or length(note) <= 500),
  created_by    uuid not null references users(id),
  created_at    timestamptz not null default now(),
  voided_at     timestamptz,
  voided_by     uuid references users(id),
  void_reason   text,
  -- a payment belongs to the same organisation as its order (tenant integrity)
  constraint payments_order_org_fk foreign key (order_id, org_id) references orders(id, org_id),
  -- either active (no void data) or voided with who, when and a non-empty reason.
  -- coalesce(): a CHECK that evaluates to NULL counts as passed, so a NULL reason must become FALSE explicitly.
  constraint payments_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) > 0 and length(void_reason) <= 500),
    false))
);
create index payments_order_idx on payments(order_id) where voided_at is null;
create index payments_org_idx on payments(org_id, created_at desc);

alter table payments enable row level security;
alter table payments force row level security;
-- read: PRINTORA staff, or the customer organisation that owns the order (customer cabinet, D-41)
create policy payments_select on payments for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
-- write: only verified PRINTORA staff, recorded as themselves
create policy payments_insert on payments for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy payments_update on payments for update
  using (app_is_internal()) with check (app_is_internal());
-- runtime role: read, add, and void (only the three void columns); never delete
grant select, insert on payments to printora_app;
grant update (voided_at, voided_by, void_reason) on payments to printora_app;

-- Money rules, checked by the database for every insert. SECURITY DEFINER: sees the order and all of its
-- payments regardless of the caller's RLS view; locks the order row so two payments entered at the same
-- moment cannot together exceed the remaining amount.
create function check_payment_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o record;
  paid bigint;
  author_test boolean;
begin
  if new.voided_at is not null or new.voided_by is not null or new.void_reason is not null then
    raise exception 'a payment cannot be created already voided';
  end if;
  select id, org_id, status, total_tiyin into o from orders where id = new.order_id for update;
  if o.id is null then raise exception 'order % not found', new.order_id; end if;
  if o.status not in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED') then
    raise exception 'order % is %: payments are accepted only from CONFIRMED on', o.id, o.status;
  end if;
  select coalesce(sum(amount_tiyin), 0) into paid from payments where order_id = o.id and voided_at is null;
  if paid + new.amount_tiyin > o.total_tiyin then
    raise exception 'payment % exceeds the remaining amount % of order %', new.amount_tiyin, o.total_tiyin - paid, o.id
      using errcode = 'check_violation', constraint = 'payments_not_above_remaining';
  end if;
  -- test and real data never mix (PO 2026-11-09, like 008)
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from (select is_test from organizations where id = new.org_id) then
    raise exception 'test and real data cannot be mixed: payment author and organisation differ'
      using errcode = 'check_violation', constraint = 'payments_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_payment_insert() from public;
create trigger payments_check_insert before insert on payments
  for each row execute function check_payment_insert();

-- A payment is immutable except for being voided once; a voided payment stays voided.
create function check_payment_update() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then
    raise exception 'payment % is already voided and cannot be changed', old.id;
  end if;
  if (new.org_id, new.order_id, new.amount_tiyin, new.method, new.paid_on, new.note, new.created_by, new.created_at)
     is distinct from (old.org_id, old.order_id, old.amount_tiyin, old.method, old.paid_on, old.note, old.created_by, old.created_at) then
    raise exception 'payment % cannot be edited — void it with a reason and enter a new one', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.voided_by is distinct from app_user_id() then
    raise exception 'payment % must be voided in the name of the current user', old.id;
  end if;
  return new;
end $$;
create trigger payments_check_update before update on payments
  for each row execute function check_payment_update();

-- An order with active payments cannot be cancelled: void its payments first (no money left hanging
-- on a cancelled order). Same transition rules as 006, plus this check.
create or replace function check_order_status_change() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and not order_status_allowed(old.status, new.status) then
    raise exception 'order % status change % -> % is not allowed', old.id, old.status, new.status;
  end if;
  if new.status = 'CANCELLED' and old.status <> 'CANCELLED'
     and exists (select 1 from payments where order_id = old.id and voided_at is null) then
    raise exception 'order % has active payments — void them before cancelling', old.id
      using errcode = 'check_violation', constraint = 'orders_no_cancel_with_payments';
  end if;
  return new;
end $$;
