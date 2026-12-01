-- 062_book_announcements — PO 02.12.2026: «Ha, shuni qil» (proposal: when a new book is added, tell the customers who take
-- books of that subject — or everyone — in Telegram, with their own price and a link; never twice for the same book).
create table book_announcements (
  book_id   uuid not null references books(id),
  org_id    uuid not null references organizations(id),
  sent_by   uuid not null references users(id),
  sent_at   timestamptz not null default now(),
  is_test   boolean not null,
  primary key (book_id, org_id)
);
alter table book_announcements enable row level security;
alter table book_announcements force row level security;
create policy book_announcements_select on book_announcements for select using (app_is_internal() or current_user = 'printora_migrator');
create policy book_announcements_insert on book_announcements for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and sent_by = app_user_id()));
grant select, insert on book_announcements to printora_app;
