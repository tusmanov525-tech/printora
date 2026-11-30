-- 050_trusted_credit — PO 30.11.2026, about 048: «Bu qonun qoidalarni saytga chiqarib bo'lmaydi.... Biz hammaga ham nasiya
-- beravermaymiz... faqat ishonchli mijozlarimizgagina bera olamiz.....»
--   * organizations.allow_credit: PRINTORA marks a trusted customer on the customer card (those who manage prices);
--   * only such a customer sees «Tez to'lov / Nasiya» in the cart and may order on nasiya; everyone else orders as before
--     (no choice, no nasiya, no 7-day rule) — the database refuses a nasiya order for anyone else;
--   * the surcharge and the days are no longer given to visitors (public_site() goes back to its 045 shape); a customer
--     reads them only for itself and only when trusted (pay_terms_for).

alter table organizations add column allow_credit boolean not null default false;
grant update (allow_credit) on organizations to printora_app;

drop function public_site();
create function public_site() returns table(phone text, address text, hours text, telegram_url text, instagram_url text, hero_title text, hero_lead text, show_prices boolean, delivery_free_from int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select phone, address, hours, telegram_url, instagram_url, hero_title, hero_lead, show_prices, delivery_free_from from site_settings where id = 1
$$;
revoke all on function public_site() from public;
grant execute on function public_site() to printora_app;

-- the terms for one customer: a row only when the customer is trusted and nasiya is switched on
create function pay_terms_for(p_org uuid) returns table(credit_markup_pct numeric, fast_pay_days int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.credit_markup_pct, s.fast_pay_days from site_settings s, organizations g
   where s.id = 1 and g.id = p_org and g.allow_credit and s.credit_markup_pct > 0
     and (app_is_internal() or (app_zone() = 'workspace' and g.id = app_org_id()))
$$;
revoke all on function pay_terms_for(uuid) from public;
grant execute on function pay_terms_for(uuid) to printora_app;

-- a nasiya order (or one with the fast-payment rule) only for a trusted customer
create function check_order_pay_term() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.pay_term is not null and not coalesce((select allow_credit from organizations where id = new.org_id), false) then
    raise exception 'pay terms only for trusted customers' using errcode = 'check_violation', constraint = 'orders_pay_term_trusted';
  end if;
  return new;
end $$;
revoke all on function check_order_pay_term() from public;
create trigger orders_pay_term_trusted before insert on orders for each row execute function check_order_pay_term();
