-- 047_credit_limit — PO 30.11.2026: «tez-tez kitob zakaz berib doimiy ishlab turuvchilar uchun qarz limitini belgilab
-- bersak... qarzi o'sha limitdan ortib ketmasligi kerak.... Qarzini eslatayotganda ham limitingiz shuncha ... eslatib turishi
-- kerak» → «Qarz limiti».
--   * organizations.credit_limit_tiyin: empty = no limit (as before); set by those who manage prices (like 044);
--   * an order is confirmed (NEW → CONFIRMED, the moment it becomes debt) only if debt + this order ≤ limit — the database
--     checks it under a lock on the customer, so two confirmations at once cannot slip past;
--   * no way around it (PO: «limitdan o'tib ketmasligini ta'minlashimiz shart») — to confirm more, the debt is paid or the limit raised;
--   * any debt counts, even 1 tiyin (PO: «1 tiyin qarz bo'lsa ham qarzing bor deymiz»);
--   * the limit is for PRINTORA only (PO: «Limit faqat o'zimiz uchun... mijoz uni bilishi ham shart emas») — it is never shown to
--     customers (cabinet, cart, Telegram); the customer is told by word of mouth.

alter table organizations add column credit_limit_tiyin bigint check (credit_limit_tiyin is null or (credit_limit_tiyin >= 0 and credit_limit_tiyin <= 9000000000000000));
grant update (credit_limit_tiyin) on organizations to printora_app;

create function check_order_credit_limit() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare lim bigint; debt bigint;
begin
  if not (old.status = 'NEW' and new.status = 'CONFIRMED') then return new; end if;
  select credit_limit_tiyin into lim from organizations where id = new.org_id for update;
  if lim is null then return new; end if;
  select coalesce(sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)), 0)
    into debt from orders o where o.org_id = new.org_id and o.id <> new.id and o.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED');
  if debt + new.total_tiyin > lim then
    raise exception 'credit limit exceeded: debt % + order % > limit %', debt, new.total_tiyin, lim
      using errcode = 'check_violation', constraint = 'orders_credit_limit';
  end if;
  return new;
end $$;
revoke all on function check_order_credit_limit() from public;
create trigger orders_credit_limit before update of status on orders for each row execute function check_order_credit_limit();

