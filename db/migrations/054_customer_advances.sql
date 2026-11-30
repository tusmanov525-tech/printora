-- 054_customer_advances — PO 30.11.2026: «Ha, shuni qil» (proposal: money a customer pays before ordering — an advance).
--   * customer_advances: money in (IN) and money given back (REFUND), by method and date; never edited or deleted, a wrong
--     row is voided with a reason (like payments, 009);
--   * when an order of the customer is confirmed, what the advance still holds pays the order by itself: a payment with
--     method ADVANCE (no new money — it is not counted in the cash boxes again);
--   * advance left = IN − REFUND − active ADVANCE payments; the customer sees it; a refund or a void never takes it below 0
--     (checked by the app under a lock on the customer; the database refuses a refund above it too);
--   * the debt limit (047) counts what the advance will pay.

alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check (method in ('CASH', 'BANK_TRANSFER', 'CARD', 'ADVANCE'));

create table customer_advances (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references organizations(id),
  kind          text not null check (kind in ('IN', 'REFUND')),
  amount_tiyin  bigint not null check (amount_tiyin > 0 and amount_tiyin <= 9000000000000000),
  method        text not null check (method in ('CASH', 'BANK_TRANSFER', 'CARD')),
  paid_on       date not null,
  note          text check (note is null or length(note) <= 500),
  is_test       boolean not null,
  created_by    uuid not null references users(id),
  created_at    timestamptz not null default now(),
  voided_at     timestamptz,
  voided_by     uuid references users(id),
  void_reason   text,
  constraint customer_advances_refund_reason check (kind <> 'REFUND' or length(btrim(coalesce(note, ''))) >= 3),
  constraint customer_advances_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) >= 3 and length(void_reason) <= 500), false))
);
create index customer_advances_org_idx on customer_advances(org_id, id);

alter table customer_advances enable row level security;
alter table customer_advances force row level security;
create policy customer_advances_select on customer_advances for select
  using (app_is_internal() or current_user = 'printora_migrator' or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy customer_advances_insert on customer_advances for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy customer_advances_update on customer_advances for update using (app_is_internal()) with check (app_is_internal());
grant select, insert on customer_advances to printora_app;
grant update (voided_at, voided_by, void_reason) on customer_advances to printora_app;

-- what the advance still holds (any zone that can see the customer's rows)
create function advance_left(p_org uuid) returns bigint language sql stable as $$
  select coalesce((select sum(case when kind = 'IN' then amount_tiyin else -amount_tiyin end) from customer_advances where org_id = p_org and voided_at is null), 0)
       - coalesce((select sum(amount_tiyin) from payments where org_id = p_org and method = 'ADVANCE' and voided_at is null), 0)
$$;
grant execute on function advance_left(uuid) to printora_app;

create function check_customer_advance() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare org_test boolean; author_test boolean;
begin
  if new.voided_at is not null then raise exception 'an advance cannot be created already voided'; end if;
  select is_test into org_test from organizations where id = new.org_id;
  select is_test into author_test from users where id = new.created_by;
  if org_test is distinct from new.is_test or author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'customer_advances_test_data_separation';
  end if;
  if new.paid_on > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'date in the future' using errcode = 'check_violation', constraint = 'customer_advances_not_future';
  end if;
  if new.kind = 'REFUND' then
    perform 1 from organizations where id = new.org_id for update;
    if new.amount_tiyin > advance_left(new.org_id) then
      raise exception 'refund above the advance left' using errcode = 'check_violation', constraint = 'customer_advances_refund_above_left';
    end if;
  end if;
  return new;
end $$;
revoke all on function check_customer_advance() from public;
create trigger customer_advances_check before insert on customer_advances for each row execute function check_customer_advance();

-- 047's debt limit: what the advance holds pays the order being confirmed
create or replace function check_order_credit_limit() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare lim bigint; debt bigint;
begin
  if not (old.status = 'NEW' and new.status = 'CONFIRMED') then return new; end if;
  select credit_limit_tiyin into lim from organizations where id = new.org_id for update;
  if lim is null then return new; end if;
  select coalesce(sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)), 0)
    into debt from orders o where o.org_id = new.org_id and o.id <> new.id and o.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED');
  if debt + new.total_tiyin - greatest(advance_left(new.org_id), 0) > lim then
    raise exception 'credit limit exceeded: debt % + order % > limit %', debt, new.total_tiyin, lim
      using errcode = 'check_violation', constraint = 'orders_credit_limit';
  end if;
  return new;
end $$;
