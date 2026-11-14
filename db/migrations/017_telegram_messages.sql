-- 017_telegram_messages — messages to customers through the Telegram bot (PO decision 14.11.2026):
--   1. holiday greetings: admin writes the text and sends it to all customers (MANUAL);
--   2. every Friday a "Juma" greeting (FRIDAY) — can be switched off or on;
--   3. once a week a reminder that PRINTORA exists (WEEKLY);
--   4. twice a week a debt reminder to customers who owe money (DEBT);
--   5. admin controls all of it: on/off, text, weekdays.
-- Automatic messages are created SWITCHED OFF with a suggested text: nothing is sent to customers until an
-- admin has read the text and switched it on. Each automatic message goes out at most once a day (unique index).
-- Recipients: Telegram chats customers linked themselves (013). The daily job runs without a user session, in
-- its own zone "cron"; the functions below answer only in that zone.

create table telegram_auto_messages (
  kind        text primary key check (kind in ('FRIDAY', 'WEEKLY', 'DEBT')),
  is_enabled  boolean not null default false,
  body        text not null check (length(btrim(body)) between 5 and 1000),
  weekdays    int[] not null check (weekdays <@ array[1,2,3,4,5,6,7] and cardinality(weekdays) between 1 and 7),  -- 1 = Monday … 7 = Sunday
  updated_by  uuid references users(id),
  updated_at  timestamptz not null default now()
);

create table telegram_broadcasts (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('MANUAL', 'FRIDAY', 'WEEKLY', 'DEBT')),
  body        text not null check (length(btrim(body)) between 5 and 1000),
  run_date    date not null,
  recipients  int not null default 0 check (recipients >= 0),
  failed      int not null default 0 check (failed >= 0),
  created_by  uuid references users(id),
  created_at  timestamptz not null default now()
);
create unique index telegram_broadcasts_auto_once on telegram_broadcasts(kind, run_date) where kind <> 'MANUAL';

alter table telegram_auto_messages enable row level security;
alter table telegram_auto_messages force row level security;
alter table telegram_broadcasts enable row level security;
alter table telegram_broadcasts force row level security;
create policy telegram_auto_messages_staff on telegram_auto_messages for all using (app_is_internal()) with check (app_is_internal());
create policy telegram_broadcasts_staff on telegram_broadcasts for all using (app_is_internal()) with check (app_is_internal());
grant select on telegram_auto_messages to printora_app;
grant update (is_enabled, body, weekdays, updated_by, updated_at) on telegram_auto_messages to printora_app;
grant select, insert on telegram_broadcasts to printora_app;
grant update (recipients, failed) on telegram_broadcasts to printora_app;

insert into telegram_auto_messages(kind, is_enabled, body, weekdays) values
  ('FRIDAY', false, 'Assalomu alaykum! Juma ayyomingiz muborak bo‘lsin! 🌙' || E'\n' || 'Hurmat bilan, PRINTORA', array[5]),
  ('WEEKLY', false, 'Assalomu alaykum! Yangi o‘quv materiallari kerakmi? PRINTORA’da kitob va ish daftarlarini tez va sifatli chop etamiz.' || E'\n' || 'Buyurtma berish: {havola}', array[3]),
  ('DEBT',   false, 'Assalomu alaykum! Eslatma: «{tashkilot}» bo‘yicha PRINTORA oldidagi qarzingiz — {qarz}.' || E'\n' || 'Batafsil: {havola}' || E'\n' || 'Hamkorligingiz uchun rahmat!', array[1,4]);

-- ---- the daily job (zone "cron") ----
create function app_is_cron() returns boolean language sql stable as $$ select app_zone() = 'cron' $$;

-- Starts today's run of one automatic message: only if it is switched on, today is one of its weekdays and it
-- has not been sent today. Returns the row to fill in, or nothing.
create function telegram_cron_start(p_kind text, p_date date) returns table(broadcast_id bigint, body text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; bid bigint;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select a.body, a.weekdays into m from telegram_auto_messages a where a.kind = p_kind and a.is_enabled;
  if not found or not (extract(isodow from p_date)::int = any(m.weekdays)) then return; end if;
  insert into telegram_broadcasts(kind, body, run_date) values (p_kind, m.body, p_date)
    on conflict (kind, run_date) where kind <> 'MANUAL' do nothing returning id into bid;
  if bid is null then return; end if;  -- already sent today
  return query select bid, m.body;
end $$;

-- Who gets it: linked chats of active customer organisations (test or real, never both). For DEBT only
-- organisations that owe money, with the amount (orders from CONFIRMED on minus active payments, D-41).
create function telegram_cron_recipients(p_kind text, p_is_test boolean) returns table(chat_id bigint, org_name text, debt_tiyin bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  return query
    with d as (
      select o.org_id, sum(o.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = o.id and p.voided_at is null))::bigint as debt
        from orders o where o.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED') group by o.org_id)
    select distinct l.chat_id, g.name, coalesce(d.debt, 0)::bigint
      from telegram_links l join organizations g on g.id = l.org_id left join d on d.org_id = g.id
     where g.is_test = p_is_test and g.status = 'ACTIVE' and (p_kind <> 'DEBT' or coalesce(d.debt, 0) > 0);
end $$;

create function telegram_cron_finish(p_id bigint, p_recipients int, p_failed int) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  update telegram_broadcasts set recipients = p_recipients, failed = p_failed where id = p_id and kind <> 'MANUAL';
end $$;

revoke all on function telegram_cron_start(text, date) from public;
revoke all on function telegram_cron_recipients(text, boolean) from public;
revoke all on function telegram_cron_finish(bigint, int, int) from public;
grant execute on function app_is_cron() to printora_app;
grant execute on function telegram_cron_start(text, date) to printora_app;
grant execute on function telegram_cron_recipients(text, boolean) to printora_app;
grant execute on function telegram_cron_finish(bigint, int, int) to printora_app;
