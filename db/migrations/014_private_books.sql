-- 014_private_books — customers' own books stay private (PO decision 13.11.2026):
--   1. books placed by PRINTORA are visible to everyone (books.org_id is null) — as before;
--   2. a customer's own books (books.org_id = that organisation) are visible only to that organisation
--      and to PRINTORA staff, and only that organisation can order them (checked by the database);
--   3. a customer may send the PDF of a book that is not in the list to the Telegram bot: it becomes a
--      book request that PRINTORA staff accept (creating the customer's private book) or reject with a reason.
-- Existing books are not changed (they stay PRINTORA catalogue books).

alter table books add column org_id uuid references organizations(id);
create index books_org_idx on books(org_id);

-- visibility: staff see all; a customer sees the PRINTORA catalogue and its own books only
drop policy books_select on books;
create policy books_select on books for select using (
  app_is_internal() or (app_zone() = 'workspace' and (org_id is null or org_id = app_org_id())));

-- a private book belongs to an organisation with the same is_test (test and real data never mix, 008)
create function check_book_owner() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare org_test boolean;
begin
  if new.org_id is null then return new; end if;
  select is_test into org_test from organizations where id = new.org_id;
  if org_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed: book is_test=% but owner organisation is_test=%', new.is_test, org_test
      using errcode = 'check_violation', constraint = 'books_owner_test_data';
  end if;
  return new;
end $$;
revoke all on function check_book_owner() from public;
create trigger books_owner before insert or update of org_id on books for each row execute function check_book_owner();

-- only the owner organisation can order a private book, whoever writes the order line
create function check_order_item_book_owner() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare owner uuid;
begin
  select org_id into owner from books where id = new.book_id;
  if owner is not null and owner <> new.org_id then
    raise exception 'book % belongs to another organisation', new.book_id
      using errcode = 'check_violation', constraint = 'order_items_book_owner';
  end if;
  return new;
end $$;
revoke all on function check_order_item_book_owner() from public;
create trigger order_items_book_owner before insert or update of book_id, org_id on order_items
  for each row execute function check_order_item_book_owner();

-- book requests (PDF through the bot). The file stays in Telegram; only its file id is stored here.
create table book_requests (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id),
  user_id        uuid not null references users(id),
  tg_file_id     text not null check (length(tg_file_id) between 1 and 300),
  file_name      text check (file_name is null or length(file_name) <= 300),
  file_size      int check (file_size is null or file_size >= 0),
  comment        text check (comment is null or length(comment) <= 1000),
  status         text not null default 'NEW' check (status in ('NEW', 'ACCEPTED', 'REJECTED')),
  book_id        uuid references books(id),
  decision_note  text check (decision_note is null or length(decision_note) <= 500),
  decided_by     uuid references users(id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  constraint book_requests_decision check (coalesce(
    (status = 'NEW' and book_id is null and decided_at is null and decided_by is null)
    or (status = 'ACCEPTED' and book_id is not null and decided_at is not null and decided_by is not null)
    or (status = 'REJECTED' and book_id is null and decided_at is not null and decided_by is not null
        and length(btrim(decision_note)) >= 3),
    false))
);
create index book_requests_org_idx on book_requests(org_id, created_at desc);

alter table book_requests enable row level security;
alter table book_requests force row level security;
create policy book_requests_select on book_requests for select using (
  app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy book_requests_update on book_requests for update using (app_is_internal()) with check (app_is_internal());
create policy book_requests_insert on book_requests for insert with check (current_user = 'printora_migrator');
grant select on book_requests to printora_app;
grant update (status, book_id, decision_note, decided_by, decided_at) on book_requests to printora_app;

-- a decision is final; the accepted book must be that organisation's private book
create function check_book_request_decision() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare owner uuid;
begin
  if old.status <> 'NEW' then
    raise exception 'book request % is already decided', old.id;
  end if;
  if new.status = 'ACCEPTED' then
    select org_id into owner from books where id = new.book_id;
    if owner is distinct from old.org_id then
      raise exception 'book request %: the accepted book must be the private book of the requesting organisation', old.id;
    end if;
  end if;
  new.decided_by := app_user_id();
  new.decided_at := now();
  return new;
end $$;
revoke all on function check_book_request_decision() from public;
create trigger book_requests_decision before update on book_requests
  for each row execute function check_book_request_decision();

-- the bot (no user session) files a request for the organisation the chat is linked to (013);
-- returns the request id, organisation name and the PRINTORA staff chats to notify
create function telegram_book_request(p_chat bigint, p_file_id text, p_name text, p_size int, p_comment text)
  returns table(request_id uuid, org_name text, staff_chats bigint[])
  language plpgsql security definer set search_path = public, pg_temp as $$
declare l record; rid uuid;
begin
  select tl.user_id, tl.org_id into l from telegram_links tl
   where tl.chat_id = p_chat and tl.org_id is not null order by tl.created_at desc limit 1;
  if not found then return; end if;
  insert into book_requests(org_id, user_id, tg_file_id, file_name, file_size, comment)
    values (l.org_id, l.user_id, p_file_id, left(p_name, 300), p_size, left(nullif(btrim(coalesce(p_comment, '')), ''), 1000))
    returning id into rid;
  insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details)
    values (l.user_id, l.org_id, 'auth', 'book_request.create', 'book_request', rid::text, jsonb_build_object('file', left(p_name, 300)));
  return query select rid, (select g.name from organizations g where g.id = l.org_id),
    array(select distinct t.chat_id from telegram_links t where t.org_id is null);
end $$;
revoke all on function telegram_book_request(bigint, text, text, int, text) from public;
grant execute on function telegram_book_request(bigint, text, text, int, text) to printora_app;
