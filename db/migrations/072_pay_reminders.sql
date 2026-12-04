-- 072_pay_reminders — PO 04.12.2026: «Ha, shuni qil» (proposal: the bot reminds a customer about its debt itself — some days
-- before the payment term ends, on the first day it is late, then once a week until paid; a «Hisob-kitob varag‘i» button;
-- on/off and the text by PRINTORA; a customer can be left out; who got what is listed; never twice a day for one order).
-- PO 04.12.2026: «Keyin shartnomaga 30 kun emas 10 kun deb qo'yish kerak.....» — the payment term is 10 days after the
-- books are handed over: the common contract text is changed (contracts made before keep their own text).
--   * pay_reminder_settings: one row (off at first);
--   * pay_reminder_optout: customers PRINTORA does not remind;
--   * pay_reminders_sent: one row per order and day it was reminded — the scheduled job only (cron zone, a function).

create table pay_reminder_settings (
  id           int primary key default 1 check (id = 1),
  is_enabled   boolean not null default false,
  days_before  int not null default 3 check (days_before between 1 and 9),
  repeat_days  int not null default 7 check (repeat_days between 3 and 30),
  text_soon    text not null default 'To‘lov muddati yaqinlashmoqda. Iltimos, o‘z vaqtida to‘lang:' check (length(text_soon) between 5 and 400),
  text_late    text not null default 'To‘lov muddati o‘tdi. Iltimos, qarzni imkon qadar tezroq to‘lang:' check (length(text_late) between 5 and 400),
  updated_by   uuid,                    -- plain uuid: the test database empties users with CASCADE
  updated_at   timestamptz not null default now()
);
insert into pay_reminder_settings(id) values (1);

create table pay_reminder_optout (
  org_id      uuid primary key references organizations(id) on delete cascade,
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now()
);

create table pay_reminders_sent (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references organizations(id),
  order_id         uuid not null references orders(id),
  kind             text not null check (kind in ('SOON', 'LATE', 'AGAIN')),
  due_on           date not null,                     -- the last day to pay
  remaining_tiyin  bigint not null check (remaining_tiyin > 0),
  sent_on          date not null,
  chats            int not null default 0,
  is_test          boolean not null,
  sent_at          timestamptz not null default now(),
  unique (order_id, sent_on)
);
create index pay_reminders_sent_day_idx on pay_reminders_sent(sent_on desc);

alter table pay_reminder_settings enable row level security;
alter table pay_reminder_settings force row level security;
alter table pay_reminder_optout enable row level security;
alter table pay_reminder_optout force row level security;
alter table pay_reminders_sent enable row level security;
alter table pay_reminders_sent force row level security;
create policy pay_reminder_settings_select on pay_reminder_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy pay_reminder_settings_update on pay_reminder_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy pay_reminder_settings_migrator on pay_reminder_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy pay_reminder_optout_select on pay_reminder_optout for select using (app_is_internal() or current_user = 'printora_migrator');
create policy pay_reminder_optout_insert on pay_reminder_optout for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy pay_reminder_optout_delete on pay_reminder_optout for delete using (app_is_internal() or current_user = 'printora_migrator');
create policy pay_reminders_sent_select on pay_reminders_sent for select using (app_is_internal() or current_user = 'printora_migrator');
create policy pay_reminders_sent_migrator on pay_reminders_sent for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
create policy pay_reminder_settings_cron on pay_reminder_settings for select using (app_is_cron());   -- the job reads the two texts
grant select on pay_reminder_settings, pay_reminders_sent to printora_app;
grant update (is_enabled, days_before, repeat_days, text_soon, text_late, updated_by, updated_at) on pay_reminder_settings to printora_app;
grant select, insert, delete on pay_reminder_optout to printora_app;

-- the scheduled job: the orders to remind about today (and marks them). One row per order and customer chat.
--   due = the first «Yetkazildi» day + 10; SOON: from due − days_before to due, once; LATE: the first time after due;
--   AGAIN: after due, when the last reminder for that order was repeat_days or more ago.
create function pay_reminder_start(p_today date, p_is_test boolean)
  returns table(org_id uuid, org_name text, order_id uuid, order_prefix text, org_number int, kind text, due_on date, remaining_tiyin bigint, chat_id bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare s record; o record; k text; n int;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select * into s from pay_reminder_settings where id = 1;
  if not found or not s.is_enabled then return; end if;
  for o in
    with d as (
      select r.id, r.org_id, r.total_tiyin, g.name, g.order_prefix, r.org_number,
             (select min((e.changed_at at time zone 'Asia/Tashkent')::date) from order_status_events e where e.order_id = r.id and e.to_status = 'DELIVERED') + 10 as due,
             r.total_tiyin - (select coalesce(sum(p.amount_tiyin), 0) from payments p where p.order_id = r.id and p.voided_at is null) as remaining
        from orders r join organizations g on g.id = r.org_id
       where r.status = 'DELIVERED' and g.is_test = p_is_test and g.status = 'ACTIVE'
         and exists (select 1 from telegram_links l where l.org_id = g.id)
         and not exists (select 1 from pay_reminder_optout x where x.org_id = g.id)
    )
    select d.*,
           (select max(x.sent_on) from pay_reminders_sent x where x.order_id = d.id) as last_sent,
           exists (select 1 from pay_reminders_sent x where x.order_id = d.id and x.kind in ('LATE', 'AGAIN')) as told_late,
           exists (select 1 from pay_reminders_sent x where x.order_id = d.id and x.kind = 'SOON') as told_soon
      from d where d.remaining > 0 and d.due is not null
  loop
    k := null;
    if o.last_sent = p_today then continue; end if;
    if p_today > o.due then
      if not o.told_late then k := 'LATE';
      elsif o.last_sent <= p_today - s.repeat_days then k := 'AGAIN'; end if;
    elsif p_today >= o.due - s.days_before and not o.told_soon then k := 'SOON';
    end if;
    if k is null then continue; end if;
    select count(*) into n from telegram_links l where l.org_id = o.org_id;
    insert into pay_reminders_sent(org_id, order_id, kind, due_on, remaining_tiyin, sent_on, chats, is_test)
      values (o.org_id, o.id, k, o.due, o.remaining, p_today, n, p_is_test);
    return query select o.org_id, o.name, o.id, o.order_prefix, o.org_number, k, o.due, o.remaining::bigint, l.chat_id
      from telegram_links l where l.org_id = o.org_id;
  end loop;
end $$;
revoke all on function pay_reminder_start(date, boolean) from public;
grant execute on function pay_reminder_start(date, boolean) to printora_app;

-- the payment term in the common contract text: 30 → 10 days (only if the sentence is still the one written in 070)
update contract_template
   set body = replace(body, 'Mahsulot topshirilgan kundan boshlab 30 (o‘ttiz) kun ichida to‘lanadi.', 'Mahsulot topshirilgan kundan boshlab 10 (o‘n) kun ichida to‘lanadi.'),
       updated_at = now()
 where id = 1 and body like '%Mahsulot topshirilgan kundan boshlab 30 (o‘ttiz) kun ichida to‘lanadi.%';
