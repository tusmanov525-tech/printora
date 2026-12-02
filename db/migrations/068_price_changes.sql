-- 068_price_changes — PO 02.12.2026: «Ha, shuni qil» (proposal: change many book prices at once — «all +8%» or a part of them,
-- rounded; a table of old and new prices and the new margin before saving; placed orders keep their prices; customers may be
-- told in Telegram; every change in the history; the last change can be undone with one button; only those who manage prices).
--   * price_changes: one row per «Tasdiqlash» (percent, rounding, how many books), test and real apart;
--   * price_change_lines: each book's old and new price — what an undo puts back. The prices themselves stay where they are
--     (books.price_tiyin + the book_prices history), so placed orders are not touched (they keep their own snapshot, D-37).
create table price_changes (
  id            bigint generated always as identity primary key,
  pct           numeric(5,1) not null check (pct <> 0 and pct between -50 and 100),
  round_tiyin   integer not null check (round_tiyin in (10000, 50000, 100000)),    -- 100 / 500 / 1 000 so'm
  books         integer not null check (books > 0),
  is_test       boolean not null,
  created_by    uuid not null references users(id),
  created_at    timestamptz not null default now(),
  undone_at     timestamptz,
  undone_by     uuid references users(id),
  notified_at   timestamptz,
  notified_by   uuid references users(id),
  constraint price_changes_undo_complete check ((undone_at is null) = (undone_by is null)),
  constraint price_changes_notify_complete check ((notified_at is null) = (notified_by is null))
);
create table price_change_lines (
  change_id   bigint not null references price_changes(id),
  book_id     uuid not null references books(id) on delete cascade,
  old_tiyin   bigint not null check (old_tiyin >= 0),
  new_tiyin   bigint not null check (new_tiyin > 0 and new_tiyin <= 10000000000),
  primary key (change_id, book_id)
);

-- test and real apart (like finance_entries): the author's flag
create function check_price_change_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select is_test from users where id = new.created_by) is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'price_changes_test_data_separation';
  end if;
  if new.undone_at is not null or new.notified_at is not null then
    raise exception 'a price change starts neither undone nor sent';
  end if;
  return new;
end $$;
revoke all on function check_price_change_insert() from public;
create trigger price_changes_check_insert before insert on price_changes for each row execute function check_price_change_insert();

-- a line's book is of the same kind (test/real) as its change
create function check_price_change_line() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select is_test from books where id = new.book_id) is distinct from (select is_test from price_changes where id = new.change_id) then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'price_change_lines_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_price_change_line() from public;
create trigger price_change_lines_check before insert on price_change_lines for each row execute function check_price_change_line();

-- undone and told only once, in the name of the current user
create function check_price_change_update() returns trigger language plpgsql as $$
begin
  if (new.pct, new.round_tiyin, new.books, new.is_test, new.created_by, new.created_at) is distinct from (old.pct, old.round_tiyin, old.books, old.is_test, old.created_by, old.created_at)
     or (old.undone_at is not null and (new.undone_at, new.undone_by) is distinct from (old.undone_at, old.undone_by))
     or (old.notified_at is not null and (new.notified_at, new.notified_by) is distinct from (old.notified_at, old.notified_by)) then
    raise exception 'price change % cannot be edited', old.id;
  end if;
  if current_user <> 'printora_migrator' and (
       (old.undone_at is null and new.undone_by is not null and new.undone_by is distinct from app_user_id())
    or (old.notified_at is null and new.notified_by is not null and new.notified_by is distinct from app_user_id())) then
    raise exception 'price change % must be changed in the name of the current user', old.id;
  end if;
  return new;
end $$;
create trigger price_changes_check_update before update on price_changes for each row execute function check_price_change_update();

alter table price_changes enable row level security;
alter table price_changes force row level security;
alter table price_change_lines enable row level security;
alter table price_change_lines force row level security;
create policy price_changes_select on price_changes for select using (app_is_internal() or current_user = 'printora_migrator');
create policy price_changes_insert on price_changes for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy price_changes_update on price_changes for update using (app_is_internal() or current_user = 'printora_migrator') with check (app_is_internal() or current_user = 'printora_migrator');
create policy price_change_lines_select on price_change_lines for select using (app_is_internal() or current_user = 'printora_migrator');
create policy price_change_lines_insert on price_change_lines for insert with check (current_user = 'printora_migrator' or app_is_internal());
grant select, insert on price_changes to printora_app;
grant update (undone_at, undone_by, notified_at, notified_by) on price_changes to printora_app;
grant select, insert on price_change_lines to printora_app;
