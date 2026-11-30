-- 053_term_reminders — PO 30.11.2026: «Ha, shuni qil» (proposal: N days before a new school term every customer gets its own
-- Telegram reminder with the books of its last order and a one-tap repeat order; who got it and who ordered after it is shown).
--   * one setting row: on/off (off at first), the term start days (MM-DD, every year), how many days before;
--   * one row per customer and term start when it was sent — never twice for the same term; the scheduled job only;
--   * the customer's chats, its last order and its books are read by the job through a function (cron zone only).

create table term_reminder_settings (
  id           int primary key default 1 check (id = 1),
  is_enabled   boolean not null default false,
  term_starts  text[] not null default array['09-02', '11-10', '01-12', '03-30']
               check (cardinality(term_starts) between 1 and 8
                      and array_to_string(term_starts, ',') ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(,(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01]))*$'),  -- real days (no 02-30) are checked by the app
  days_before  int not null default 14 check (days_before between 1 and 60),
  updated_by   uuid,                    -- plain uuid: the test database empties users with CASCADE
  updated_at   timestamptz not null default now()
);
insert into term_reminder_settings(id) values (1);

create table term_reminders_sent (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references organizations(id),
  term_start  date not null,
  order_id    uuid references orders(id),   -- the order whose books were offered again
  chats       int not null default 0,
  is_test     boolean not null,
  sent_at     timestamptz not null default now(),
  unique (org_id, term_start)
);

alter table term_reminder_settings enable row level security;
alter table term_reminder_settings force row level security;
alter table term_reminders_sent enable row level security;
alter table term_reminders_sent force row level security;
create policy term_reminder_settings_select on term_reminder_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy term_reminder_settings_update on term_reminder_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy term_reminder_settings_migrator on term_reminder_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy term_reminders_sent_select on term_reminders_sent for select using (app_is_internal() or current_user = 'printora_migrator');
create policy term_reminders_sent_migrator on term_reminders_sent for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on term_reminder_settings, term_reminders_sent to printora_app;
grant update (is_enabled, term_starts, days_before, updated_by, updated_at) on term_reminder_settings to printora_app;

-- the scheduled job: customers to remind today (and marks them as reminded for that term). One row per customer chat.
create function term_reminder_start(p_today date, p_is_test boolean)
  returns table(org_id uuid, org_name text, term_start date, order_id uuid, chat_id bigint, items jsonb)
  language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare s record; d date; o record; last_order uuid; n int;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select * into s from term_reminder_settings where id = 1;
  if not found or not s.is_enabled then return; end if;
  -- the nearest term start from today on (this year or next)
  select min(x) into d from (
    select case when make_date(extract(year from p_today)::int, split_part(t, '-', 1)::int, split_part(t, '-', 2)::int) >= p_today
                then make_date(extract(year from p_today)::int, split_part(t, '-', 1)::int, split_part(t, '-', 2)::int)
                else make_date(extract(year from p_today)::int + 1, split_part(t, '-', 1)::int, split_part(t, '-', 2)::int) end as x
      from unnest(s.term_starts) t) z;
  if d is null or p_today < d - s.days_before or p_today >= d then return; end if;  -- not the reminding days
  for o in
    select g.id, g.name from organizations g
     where g.is_test = p_is_test and g.status = 'ACTIVE'
       and exists (select 1 from telegram_links l where l.org_id = g.id)
       and exists (select 1 from orders r where r.org_id = g.id and r.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED'))
       and not exists (select 1 from term_reminders_sent t where t.org_id = g.id and t.term_start = d)
  loop
    select r.id into last_order from orders r where r.org_id = o.id and r.status in ('CONFIRMED', 'PRINTING', 'READY', 'DELIVERED') order by r.created_at desc limit 1;
    select count(*) into n from telegram_links l where l.org_id = o.id;
    insert into term_reminders_sent(org_id, term_start, order_id, chats, is_test) values (o.id, d, last_order, n, p_is_test);
    return query
      select o.id, o.name, d, last_order, l.chat_id,
             (select coalesce(jsonb_agg(jsonb_build_object('title', regexp_replace(i.title_snapshot, '\s*\(TEST\)$', ''), 'qty', i.quantity) order by i.quantity desc), '[]'::jsonb)
                from order_items i where i.order_id = last_order)
        from telegram_links l where l.org_id = o.id;
  end loop;
end $$;
revoke all on function term_reminder_start(date, boolean) from public;
grant execute on function term_reminder_start(date, boolean) to printora_app;
