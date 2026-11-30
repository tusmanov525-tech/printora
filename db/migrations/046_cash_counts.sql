-- 046_cash_counts — PO 30.11.2026: «Ha, shuni qil» (proposal: at the end of the day a staff member counts the cash in the
-- box, the app compares it with what «Naqd pul» should hold; a difference needs a reason and the Owner is told in Telegram;
-- the evening report says whether the cash was counted).
--   * one row per count, never edited or deleted (a re-count is a new row; the last one of the day is the day's result);
--   * expected = the «Naqd pul» balance computed by the server at that moment (not typed by the person);
--   * test and real data never mix (is_test set by the server, checked against the author, like finance_entries).

create table cash_counts (
  id              bigint generated always as identity primary key,
  count_date      date not null,
  counted_tiyin   bigint not null check (counted_tiyin >= 0 and counted_tiyin <= 9000000000000000),
  expected_tiyin  bigint not null check (abs(expected_tiyin) <= 9000000000000000),
  note            text check (note is null or length(note) <= 500),
  is_test         boolean not null,
  created_by      uuid not null references users(id),
  created_at      timestamptz not null default now(),
  constraint cash_counts_reason check (counted_tiyin = expected_tiyin or length(btrim(coalesce(note, ''))) >= 3)
);
create index cash_counts_day_idx on cash_counts(is_test, count_date desc, id desc);

alter table cash_counts enable row level security;
alter table cash_counts force row level security;
create policy cash_counts_select on cash_counts for select using (app_is_internal() or current_user = 'printora_migrator');
create policy cash_counts_insert on cash_counts for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
grant select, insert on cash_counts to printora_app;

create function check_cash_count_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare author_test boolean;
begin
  if new.count_date > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'count date is in the future' using errcode = 'check_violation', constraint = 'cash_counts_not_future';
  end if;
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'cash_counts_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_cash_count_insert() from public;
create trigger cash_counts_check_insert before insert on cash_counts for each row execute function check_cash_count_insert();

-- where to tell the Owner about a difference: the Owners' own Telegram chats (staff read only their own link otherwise)
create function cash_count_owner_chats() returns table(chat_id bigint)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (app_zone() = 'internal' and app_has_internal_role()) then return; end if;
  return query
    select l.chat_id from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
      join telegram_links l on l.user_id = r.user_id and l.org_id is null
     where p.is_owner and u.status = 'ACTIVE';
end $$;
revoke all on function cash_count_owner_chats() from public;
grant execute on function cash_count_owner_chats() to printora_app;
