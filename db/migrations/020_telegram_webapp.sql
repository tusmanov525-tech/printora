-- 020_telegram_webapp — PRINTORA inside Telegram (PO decision 15.11.2026: «Ha, A variantni boshla»):
--   * the customer store opens inside Telegram (Mini App) without a login code;
--   * the bot answers three quick buttons: my orders, my debt, repeat an order.
--
-- Who may enter without a code: only a Telegram account that has shared ITS OWN contact with the bot, and whose
-- Telegram-confirmed phone number is the phone of an active customer user (the same proof the bot login code
-- uses since 13.11.2026). A plain notification link (013) is NOT enough: it could have been made for another
-- person's Telegram. PRINTORA staff never enter this way — they keep using the login code.

create table telegram_logins (
  chat_id       bigint primary key,           -- private chat id = Telegram user id
  user_id       uuid not null references users(id),
  phone         text not null,                -- the phone Telegram confirmed; must still be the user's phone
  confirmed_at  timestamptz not null default now()
);
create index telegram_logins_user_idx on telegram_logins(user_id);

alter table telegram_logins enable row level security;
alter table telegram_logins force row level security;
-- a customer may see and remove its own record ("Uzish"); everything else goes through the functions below
create policy telegram_logins_select on telegram_logins for select using (
  current_user = 'printora_migrator' or (app_zone() = 'workspace' and user_id = app_user_id()));
create policy telegram_logins_delete on telegram_logins for delete using (
  current_user = 'printora_migrator' or (app_zone() = 'workspace' and user_id = app_user_id()));
create policy telegram_logins_write on telegram_logins for insert with check (current_user = 'printora_migrator');
create policy telegram_logins_update on telegram_logins for update using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select, delete on telegram_logins to printora_app;

-- 1) the bot received the sender's own contact: remember this Telegram account for that customer.
--    Returns 'ok' | 'unknown' (no such active customer) | 'staff' (PRINTORA staff: code login only).
--    Also links the chat for notifications in each of the customer's organisations.
create function telegram_webapp_enable(p_chat bigint, p_phone text) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare u record;
begin
  select id into u from users where phone = p_phone and status = 'ACTIVE';
  if not found then return 'unknown'; end if;
  if exists (select 1 from internal_roles r where r.user_id = u.id) then return 'staff'; end if;
  if not exists (select 1 from memberships m join organizations o on o.id = m.org_id and o.status = 'ACTIVE' where m.user_id = u.id) then
    return 'unknown';
  end if;
  insert into telegram_logins(chat_id, user_id, phone) values (p_chat, u.id, p_phone)
    on conflict (chat_id) do update set user_id = excluded.user_id, phone = excluded.phone, confirmed_at = now();
  insert into telegram_links(user_id, org_id, chat_id)
    select u.id, m.org_id, p_chat from memberships m join organizations o on o.id = m.org_id and o.status = 'ACTIVE' where m.user_id = u.id
    on conflict on constraint telegram_links_one do update set chat_id = excluded.chat_id;
  insert into audit_log(actor_user_id, zone, action, entity, entity_id, details)
    values (u.id, 'auth', 'telegram.webapp_enable', 'user', u.id::text, '{}'::jsonb);
  return 'ok';
end $$;
revoke all on function telegram_webapp_enable(bigint, text) from public;
grant execute on function telegram_webapp_enable(bigint, text) to printora_app;

-- 2) who is this Telegram account? Only a still-valid record answers: active customer, same phone, not staff.
create function telegram_webapp_user(p_chat bigint) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.user_id from telegram_logins l join users u on u.id = l.user_id
   where l.chat_id = p_chat and u.status = 'ACTIVE' and u.phone = l.phone
     and not exists (select 1 from internal_roles r where r.user_id = u.id)
     and exists (select 1 from memberships m join organizations o on o.id = m.org_id and o.status = 'ACTIVE' where m.user_id = u.id)
$$;
revoke all on function telegram_webapp_user(bigint) from public;
grant execute on function telegram_webapp_user(bigint) to printora_app;

-- 3) quick buttons: the last orders and the debt of the organisations this chat is linked to (013 links —
--    the same chats already receive these orders' notifications, so nothing new is disclosed).
create function telegram_my_orders(p_chat bigint, p_limit int)
  returns table(order_id uuid, order_prefix text, org_number int, org_name text, status text, total_tiyin bigint, paid_tiyin bigint, created_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select r.id, g.order_prefix, r.org_number, g.name, r.status, r.total_tiyin,
         (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = r.id and p.voided_at is null)::bigint,
         r.created_at
    from orders r join organizations g on g.id = r.org_id
   where r.org_id in (select l.org_id from telegram_links l where l.chat_id = p_chat and l.org_id is not null)
   order by r.created_at desc limit least(greatest(p_limit, 1), 10)
$$;
revoke all on function telegram_my_orders(bigint, int) from public;
grant execute on function telegram_my_orders(bigint, int) to printora_app;

create function telegram_my_debt(p_chat bigint)
  returns table(org_name text, debt_tiyin bigint, unpaid_orders int)
  language sql stable security definer set search_path = public, pg_temp as $$
  select g.name,
         coalesce(sum(x.remaining), 0)::bigint,
         count(*) filter (where x.remaining > 0)::int
    from organizations g
    left join lateral (
      select r.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = r.id and p.voided_at is null) as remaining
        from orders r where r.org_id = g.id and r.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED')
    ) x on true
   where g.id in (select l.org_id from telegram_links l where l.chat_id = p_chat and l.org_id is not null)
   group by g.id, g.name order by g.name
$$;
revoke all on function telegram_my_debt(bigint) from public;
grant execute on function telegram_my_debt(bigint) to printora_app;
