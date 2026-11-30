-- 045_delivery — PO 30.11.2026: «Odatda biz 100 ta va undan ortiq zakazlar tushsa, o'zimiz yetkazib beramiz. Undan kamini
-- taksi chaqirib bervoramiz. Ular o'zi olvoladi... Bu Namangan viloyati ichida amal qiladigan tartib...» + who pays the
-- taxi: «Mijoz to'laydi, shuni qil».
--   * the order gets its delivery method when placed: from N copies (default 100, the Owner changes it in «Sayt») PRINTORA
--     delivers itself, below that it goes by taxi and the customer pays the driver; staff may switch it while open;
--   * «Jo'natildi»: who took it (a staff member) or the taxi driver's phone and car — the customer is told in Telegram;
--   * handing over stays as before (012): the customer confirms, or staff mark «Yetkazildi» with how they know.

alter table site_settings add column delivery_free_from int not null default 100 check (delivery_free_from between 1 and 100000);

alter table orders
  add column delivery_method text check (delivery_method in ('PRINTORA', 'TAXI')),
  add column dispatched_at   timestamptz,
  add column dispatched_by   uuid references users(id),
  add column courier_id      uuid references users(id),
  add column courier_name    text, -- the name as it was when sent: customers do not read staff accounts
  add column taxi_phone      text check (taxi_phone is null or taxi_phone ~ '^\+998[0-9]{9}$'),
  add column taxi_car        text check (taxi_car is null or length(btrim(taxi_car)) between 2 and 20);
alter table orders add constraint orders_dispatch_complete check (
  dispatched_at is null
  or (dispatched_by is not null and ((delivery_method = 'PRINTORA' and courier_id is not null) or (delivery_method = 'TAXI' and taxi_phone is not null))));
grant update (delivery_method, dispatched_at, dispatched_by, courier_id, courier_name, taxi_phone, taxi_car) on orders to printora_app;
grant update (delivery_free_from) on site_settings to printora_app;

-- visitors and customers read the rule with the other public settings (038)
drop function public_site();
create function public_site() returns table(phone text, address text, hours text, telegram_url text, instagram_url text, hero_title text, hero_lead text, show_prices boolean, delivery_free_from int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select phone, address, hours, telegram_url, instagram_url, hero_title, hero_lead, show_prices, delivery_free_from from site_settings where id = 1
$$;
revoke all on function public_site() from public;
grant execute on function public_site() to printora_app;
