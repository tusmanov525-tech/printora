-- 043_order_feedback — PO decision 30.11.2026: «Shuni qil» (proposal: after delivery the customer rates the order 1–5
-- in Telegram and may write a comment; PRINTORA sees it on the order, in the reports, and hears at once about a low one).
--   * one rating per order, only for a delivered order, only by that customer's organisation;
--   * from the site: a member of the organisation; from Telegram: a chat linked to that organisation (checked here);
--   * the customer may change the rating or add a comment later; PRINTORA only reads it.

create table order_feedback (
  order_id    uuid primary key references orders(id),
  org_id      uuid not null references organizations(id),
  rating      int not null check (rating between 1 and 5),
  comment     text check (comment is null or length(comment) <= 1000),
  via         text not null check (via in ('SITE', 'TELEGRAM')),
  user_id     uuid references users(id),
  chat_id     bigint,
  is_test     boolean not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index order_feedback_org_idx on order_feedback(org_id, created_at desc);

create function check_order_feedback() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  select r.org_id, r.status, g.is_test into o from orders r join organizations g on g.id = r.org_id where r.id = new.order_id;
  if not found or o.org_id <> new.org_id or o.is_test <> new.is_test then
    raise exception 'feedback does not match its order' using errcode = 'check_violation', constraint = 'order_feedback_order_match';
  end if;
  if o.status <> 'DELIVERED' then
    raise exception 'only a delivered order is rated' using errcode = 'check_violation', constraint = 'order_feedback_delivered_only';
  end if;
  if tg_op = 'UPDATE' and (new.order_id <> old.order_id or new.org_id <> old.org_id or new.is_test <> old.is_test or new.created_at <> old.created_at) then
    raise exception 'feedback keeps its order';
  end if;
  return new;
end $$;
revoke all on function check_order_feedback() from public;
create trigger order_feedback_check before insert or update on order_feedback for each row execute function check_order_feedback();

alter table order_feedback enable row level security;
alter table order_feedback force row level security;
create policy order_feedback_select on order_feedback for select
  using (app_is_internal() or current_user = 'printora_migrator' or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy order_feedback_insert on order_feedback for insert
  with check (app_zone() = 'workspace' and org_id = app_org_id() and user_id = app_user_id() and via = 'SITE');
create policy order_feedback_update on order_feedback for update
  using (app_zone() = 'workspace' and org_id = app_org_id())
  with check (app_zone() = 'workspace' and org_id = app_org_id() and user_id = app_user_id());
create policy order_feedback_migrator on order_feedback for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select, insert on order_feedback to printora_app;
grant update (rating, comment, user_id, via, updated_at) on order_feedback to printora_app;

-- the Telegram button «★★★★»: only a chat linked to the order's organisation; returns ok | denied | not_delivered
create function feedback_from_telegram(p_chat bigint, p_order uuid, p_rating int) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  if app_zone() is distinct from 'auth' then raise exception 'auth zone only'; end if;
  if p_rating not between 1 and 5 then return 'denied'; end if;
  select r.org_id, r.status, g.is_test into o from orders r join organizations g on g.id = r.org_id where r.id = p_order;
  if not found or not exists (select 1 from telegram_links l where l.chat_id = p_chat and l.org_id = o.org_id) then return 'denied'; end if;
  if o.status <> 'DELIVERED' then return 'not_delivered'; end if;
  insert into order_feedback(order_id, org_id, rating, via, chat_id, is_test) values (p_order, o.org_id, p_rating, 'TELEGRAM', p_chat, o.is_test)
    on conflict (order_id) do update set rating = excluded.rating, via = 'TELEGRAM', chat_id = excluded.chat_id, updated_at = now();
  return 'ok';
end $$;
revoke all on function feedback_from_telegram(bigint, uuid, int) from public;
grant execute on function feedback_from_telegram(bigint, uuid, int) to printora_app;

-- who hears about a low rating: the Owner and those who manage orders, with a staff Telegram link
create function feedback_staff_chats() returns setof bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct l.chat_id
    from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
    join telegram_links l on l.user_id = r.user_id and l.org_id is null
   where u.status = 'ACTIVE' and (p.is_owner or 'orders.manage' = any(p.permissions))
$$;
revoke all on function feedback_staff_chats() from public;
grant execute on function feedback_staff_chats() to printora_app;

-- the alert text: the order number and customer of a LOW rating only (nothing for other orders)
create function feedback_notice(p_order uuid) returns table(order_prefix text, org_number int, org_name text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select g.order_prefix, o.org_number, g.name
    from order_feedback f join orders o on o.id = f.order_id join organizations g on g.id = o.org_id
   where f.order_id = p_order and f.rating <= 2
$$;
revoke all on function feedback_notice(uuid) from public;
grant execute on function feedback_notice(uuid) to printora_app;
