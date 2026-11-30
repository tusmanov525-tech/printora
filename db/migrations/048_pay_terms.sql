-- 048_pay_terms — PO 30.11.2026: «Agar mijoz pulini kitobni olishi bilan yoki 1-2 kunda qilib bersa, unga aytaylik betini
-- 120 so'mdan, agar uzoqroq muddatga nasiya qilsa 130 yoki undan ortiqroq summaga qila olishimiz kerak»; when a customer
-- promised to pay fast and did not — «A variant» (the order moves to the nasiya price by itself); the period — «Kunini 7 kun
-- deb belgilasa bo'ladimi?» (default 7 days, the Owner changes it).
--   * the Owner sets in «Sayt»: the nasiya surcharge % (0 = switched off, nothing changes) and the fast-payment days;
--   * the customer chooses when ordering: «Tez to'lov» (the usual price) or «Nasiya» (+ surcharge); the order keeps the
--     choice, the % and the days it was placed with; each line keeps its fast-payment price (fast_unit_tiyin);
--   * fast payment = paid in full within N days after the books were received; otherwise the scheduled job moves the
--     order to the nasiya price (lines and total together, once) and the customer is told in Telegram.

alter table site_settings
  add column credit_markup_pct numeric(5,2) not null default 0 check (credit_markup_pct >= 0 and credit_markup_pct <= 50),
  add column fast_pay_days int not null default 7 check (fast_pay_days between 1 and 60);
grant update (credit_markup_pct, fast_pay_days) on site_settings to printora_app;

alter table orders
  add column pay_term    text check (pay_term in ('FAST', 'CREDIT')),
  add column credit_pct  numeric(5,2) not null default 0 check (credit_pct >= 0 and credit_pct <= 50),
  add column pay_days    int check (pay_days between 1 and 60),
  add column repriced_at timestamptz;
alter table orders add constraint orders_pay_term_complete check (
  (pay_term is null and repriced_at is null) or (pay_term is not null and credit_pct > 0 and pay_days is not null));
alter table orders add constraint orders_repriced_is_credit check (repriced_at is null or pay_term = 'CREDIT');

alter table order_items add column fast_unit_tiyin bigint check (fast_unit_tiyin is null or (fast_unit_tiyin > 0 and fast_unit_tiyin <= unit_price_tiyin));
-- 044 said «list price ≥ the line price»; with the nasiya surcharge the line can be above the list price
alter table order_items drop constraint order_items_check1;
alter table order_items add constraint order_items_list_positive check (list_unit_tiyin is null or list_unit_tiyin > 0);

-- the scheduled job runs as the table owner; FORCE RLS applies to it too, so let the owner role through
create policy orders_owner_select on orders for select using (current_user = 'printora_migrator');
create policy order_items_owner_select on order_items for select using (current_user = 'printora_migrator');
-- lines stay unchangeable (K-10) — except their price, inside the reprice function below, which raises this flag
create policy order_items_owner_update on order_items for update
  using (current_user = 'printora_migrator' and current_setting('app.repricing', true) = 'on')
  with check (current_user = 'printora_migrator' and current_setting('app.repricing', true) = 'on');
create policy payments_owner_select on payments for select using (current_user = 'printora_migrator');
create policy org_owner_select on organizations for select using (current_user = 'printora_migrator');
create policy telegram_links_owner_select on telegram_links for select using (current_user = 'printora_migrator');
create policy audit_owner_insert on audit_log for insert with check (current_user = 'printora_migrator');

-- the late fast-payment orders move to the nasiya price; returns one row per customer chat (chat_id null when none)
create function reprice_late_fast_orders(p_today date, p_is_test boolean)
  returns table(order_id uuid, order_prefix text, org_number int, old_total bigint, new_total bigint, due date, chat_id bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare o record; nt bigint;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  perform set_config('app.repricing', 'on', true);
  for o in
    select r.id, r.org_id, r.total_tiyin, r.credit_pct, g.order_prefix, r.org_number,
           ((r.received_at at time zone 'Asia/Tashkent')::date + r.pay_days) as due
      from orders r join organizations g on g.id = r.org_id
     where g.is_test = p_is_test and r.pay_term = 'FAST' and r.status = 'DELIVERED' and r.received_at is not null
       and ((r.received_at at time zone 'Asia/Tashkent')::date + r.pay_days) < p_today
       and r.total_tiyin > (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = r.id and p.voided_at is null)
     for update of r
  loop
    update order_items i
       set unit_price_tiyin = round(i.fast_unit_tiyin * (100 + o.credit_pct) / 10000.0) * 100,
           line_total_tiyin = round(i.fast_unit_tiyin * (100 + o.credit_pct) / 10000.0) * 100 * i.quantity
     where i.order_id = o.id and i.fast_unit_tiyin is not null;
    select coalesce(sum(line_total_tiyin), 0) into nt from order_items where order_id = o.id;
    update orders set total_tiyin = nt, pay_term = 'CREDIT', repriced_at = now(), updated_at = now() where id = o.id;
    insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details)
      values (null, o.org_id, 'cron', 'order.repriced_credit', 'order', o.id::text,
              jsonb_build_object('old_total_tiyin', o.total_tiyin, 'new_total_tiyin', nt, 'credit_pct', o.credit_pct, 'due', o.due));
    return query
      select o.id, o.order_prefix, o.org_number, o.total_tiyin::bigint, nt, o.due, l.chat_id
        from (select 1) one left join telegram_links l on l.org_id = o.org_id;
  end loop;
  perform set_config('app.repricing', 'off', true);
end $$;
revoke all on function reprice_late_fast_orders(date, boolean) from public;
grant execute on function reprice_late_fast_orders(date, boolean) to printora_app;

-- visitors and customers read the terms with the other public settings (038, 045)
drop function public_site();
create function public_site() returns table(phone text, address text, hours text, telegram_url text, instagram_url text, hero_title text, hero_lead text,
    show_prices boolean, delivery_free_from int, credit_markup_pct numeric, fast_pay_days int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select phone, address, hours, telegram_url, instagram_url, hero_title, hero_lead, show_prices, delivery_free_from, credit_markup_pct, fast_pay_days
    from site_settings where id = 1
$$;
revoke all on function public_site() from public;
grant execute on function public_site() to printora_app;
