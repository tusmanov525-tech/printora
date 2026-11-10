-- 008_test_data_separation — test and real data never mix (PO decision 2026-11-09).
-- Local test mode marks interface-created organisations, owners and books as is_test (server-side,
-- src/lib/testMode.ts). The database guarantees, whoever runs the statement:
--   1. is_test of organizations, users and books never changes after creation (no test→real or real→test);
--   2. a membership joins a user and an organisation with the SAME is_test;
--   3. an order line uses a book with the same is_test as the organisation (PO: strict separation);
--   4. an order's author (created_by) has the same is_test as the organisation.
-- This migration changes NO existing rows. It first checks that existing data is already separated
-- and stops (nothing applied) if it is not.

do $$
declare n int;
begin
  select count(*) into n from memberships m join users u on u.id = m.user_id join organizations o on o.id = m.org_id
   where u.is_test <> o.is_test;
  if n > 0 then raise exception '008: % membership(s) mix test and real data — resolve before applying', n; end if;
  select count(*) into n from order_items i join books b on b.id = i.book_id join organizations o on o.id = i.org_id
   where b.is_test <> o.is_test;
  if n > 0 then raise exception '008: % order line(s) mix test and real data — resolve before applying', n; end if;
  select count(*) into n from orders r join users u on u.id = r.created_by join organizations o on o.id = r.org_id
   where u.is_test <> o.is_test;
  if n > 0 then raise exception '008: % order(s) mix test and real data — resolve before applying', n; end if;
end $$;

-- 1. is_test is fixed at creation
create function check_is_test_immutable() returns trigger language plpgsql as $$
begin
  if new.is_test is distinct from old.is_test then
    raise exception '% % is_test cannot be changed (test and real data are kept apart)', tg_table_name, old.id;
  end if;
  return new;
end $$;
create trigger organizations_is_test_immutable before update of is_test on organizations
  for each row execute function check_is_test_immutable();
create trigger users_is_test_immutable before update of is_test on users
  for each row execute function check_is_test_immutable();
create trigger books_is_test_immutable before update of is_test on books
  for each row execute function check_is_test_immutable();

-- 2–4. Same is_test on both sides. SECURITY DEFINER: the check must see the related rows even when
-- RLS hides them from the caller (e.g. a customer's order line referring to a book or user).
create function check_test_data_separation() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  org_test boolean;
  other_test boolean;
  what text;
begin
  select is_test into org_test from organizations where id = new.org_id;
  if tg_table_name = 'memberships' then
    select is_test into other_test from users where id = new.user_id;  what := 'member';
  elsif tg_table_name = 'order_items' then
    select is_test into other_test from books where id = new.book_id;  what := 'book';
  else -- orders
    if new.created_by is null then return new; end if;
    select is_test into other_test from users where id = new.created_by;  what := 'author';
  end if;
  if org_test is not null and other_test is not null and org_test <> other_test then
    raise exception 'test and real data cannot be mixed: % is_test=% but organisation is_test=%', what, other_test, org_test
      using errcode = 'check_violation', constraint = tg_table_name || '_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_test_data_separation() from public;
create trigger memberships_test_data_separation before insert or update of user_id, org_id on memberships
  for each row execute function check_test_data_separation();
create trigger order_items_test_data_separation before insert or update of book_id, org_id on order_items
  for each row execute function check_test_data_separation();
create trigger orders_test_data_separation before insert or update of created_by, org_id on orders
  for each row execute function check_test_data_separation();
