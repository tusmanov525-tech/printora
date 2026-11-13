-- 013_telegram — Telegram bot notifications (D-60; PO 13.11.2026: bot @printora_uz_bot).
--   * a user links a Telegram chat from the app: the app creates a one-time code (15 minutes), the user opens
--     t.me/printora_uz_bot?start=<code>, Telegram sends "/start <code>" to our webhook, the code is claimed;
--   * customers link per organisation (they get messages about that organisation's orders and payments);
--     PRINTORA staff link without an organisation (they get "new order" / "customer received" messages);
--   * a chat id is personal data: customers see only their own links; nothing else about chats is stored.

create table telegram_link_codes (
  code        text primary key check (code ~ '^[A-Za-z0-9_-]{16,64}$'),
  user_id     uuid not null references users(id),
  org_id      uuid references organizations(id),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table telegram_links (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id),
  org_id      uuid references organizations(id),   -- null = PRINTORA staff link
  chat_id     bigint not null,
  created_at  timestamptz not null default now(),
  constraint telegram_links_one unique nulls not distinct (user_id, org_id)
);
create index telegram_links_org_idx on telegram_links(org_id);

alter table telegram_link_codes enable row level security;
alter table telegram_link_codes force row level security;
alter table telegram_links enable row level security;
alter table telegram_links force row level security;

-- codes: a customer creates codes for itself in its active organisation; staff for itself without one.
-- Claiming (webhook) and sending notifications run on the server in the internal zone.
create policy telegram_link_codes_select on telegram_link_codes for select using (app_is_internal());
create policy telegram_link_codes_insert on telegram_link_codes for insert with check (
  app_is_internal()
  or (app_zone() = 'workspace' and user_id = app_user_id() and org_id = app_org_id()));
create policy telegram_link_codes_update on telegram_link_codes for update using (app_is_internal()) with check (app_is_internal());

create policy telegram_links_select on telegram_links for select using (
  app_is_internal() or (app_zone() = 'workspace' and user_id = app_user_id() and org_id = app_org_id()));
create policy telegram_links_insert on telegram_links for insert with check (app_is_internal());
create policy telegram_links_update on telegram_links for update using (app_is_internal()) with check (app_is_internal());
create policy telegram_links_delete on telegram_links for delete using (
  app_is_internal() or (app_zone() = 'workspace' and user_id = app_user_id() and org_id = app_org_id()));

grant select, insert on telegram_link_codes to printora_app;
grant update (used_at) on telegram_link_codes to printora_app;
grant select, insert, delete on telegram_links to printora_app;
grant update (chat_id) on telegram_links to printora_app;

-- test/real separation: a code is created only for the current user in its own (membership-checked) organisation,
-- and memberships already join a user and an organisation with the same is_test (008).

-- The webhook has no logged-in user, and "internal" requires a real staff member (002). So the two server-side
-- steps run as SECURITY DEFINER functions with their own narrow checks:

-- 1) claim a one-time code (only a valid, unused, unexpired code links anything)
create function telegram_claim_link(p_code text, p_chat bigint) returns table(linked boolean, org_name text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare c record;
begin
  select tc.user_id, tc.org_id into c from telegram_link_codes tc
   where tc.code = p_code and tc.used_at is null and tc.expires_at > now() for update;
  if not found then return query select false, null::text; return; end if;
  update telegram_link_codes set used_at = now() where code = p_code;
  insert into telegram_links(user_id, org_id, chat_id) values (c.user_id, c.org_id, p_chat)
    on conflict on constraint telegram_links_one do update set chat_id = excluded.chat_id;
  insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details)
    values (c.user_id, c.org_id, 'auth', 'telegram.link', 'user', c.user_id::text, '{}'::jsonb);
  return query select true, (select g.name from organizations g where g.id = c.org_id);
end $$;
revoke all on function telegram_claim_link(text, bigint) from public;
grant execute on function telegram_claim_link(text, bigint) to printora_app;

-- 2) who to notify about an order — only for a caller who may see that order (staff, or the customer itself).
--    p_staff = true: PRINTORA staff chats; false: the order's customer chats.
create function telegram_order_notice(p_order uuid, p_staff boolean)
  returns table(chat_id bigint, order_prefix text, org_number int, org_name text, status text, total_tiyin bigint, paid_tiyin bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  select r.id, r.org_id, r.org_number, r.status, r.total_tiyin, g.order_prefix, g.name into o
    from orders r join organizations g on g.id = r.org_id where r.id = p_order;
  if not found then return; end if;
  -- current_user is the owner here, so check the caller's context directly (not app_is_internal())
  if not ((app_zone() = 'internal' and app_has_internal_role())
          or (app_zone() = 'workspace' and o.org_id = app_org_id()
              and exists (select 1 from memberships m where m.user_id = app_user_id() and m.org_id = o.org_id))) then
    return;
  end if;
  return query
    select l.chat_id, o.order_prefix, o.org_number, o.name, o.status, o.total_tiyin,
           (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null)::bigint
      from telegram_links l
     where (p_staff and l.org_id is null) or (not p_staff and l.org_id = o.org_id);
end $$;
revoke all on function telegram_order_notice(uuid, boolean) from public;
grant execute on function telegram_order_notice(uuid, boolean) to printora_app;
