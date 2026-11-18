-- 021_message_time — the admin chooses at what time each automatic message goes out (PO decision 18.11.2026:
-- «Men o'zim xohlagan vaqtimni qo'ya oladugan qilib ber. U yerda vaqt tanlay olish tugmachasi bo'lsin.»).
-- Time is Tashkent time, from 06:00 to 22:00 in 15-minute steps (no messages to customers at night).
-- The scheduler now calls the job often; a message goes out on the first run at or after its time — but not more
-- than 3 hours late (if the scheduler was down, a morning greeting is not sent in the evening). Still once a day.

alter table telegram_auto_messages add column send_time time not null default '09:00'
  check (send_time between '06:00' and '22:00' and extract(minute from send_time)::int % 15 = 0 and extract(second from send_time) = 0);
grant update (send_time) on telegram_auto_messages to printora_app;

drop function telegram_cron_start(text, date);
create function telegram_cron_start(p_kind text, p_date date, p_time time) returns table(broadcast_id bigint, body text)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare m record; bid bigint;
begin
  if not app_is_cron() then raise exception 'cron only'; end if;
  select a.body, a.weekdays, a.send_time into m from telegram_auto_messages a where a.kind = p_kind and a.is_enabled;
  if not found or not (extract(isodow from p_date)::int = any(m.weekdays)) then return; end if;
  if p_time < m.send_time or p_time >= m.send_time + interval '3 hours' then return; end if;  -- not its time
  insert into telegram_broadcasts(kind, body, run_date) values (p_kind, m.body, p_date)
    on conflict (kind, run_date) where kind <> 'MANUAL' do nothing returning id into bid;
  if bid is null then return; end if;  -- already sent today
  return query select bid, m.body;
end $$;
revoke all on function telegram_cron_start(text, date, time) from public;
grant execute on function telegram_cron_start(text, date, time) to printora_app;
