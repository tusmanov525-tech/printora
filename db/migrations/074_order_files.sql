-- 074_order_files — PO 17.12.2026: «30 GB oladigan bo'ldim. Shunga dasturda serverdan PDF fayllarni o'chira oladigan
-- imkoniyat bo'ladigan qilishimiz kerak.» (with the plan: the print file of an order is uploaded as a PDF on the site — the
-- Telegram bot cannot take big files; the customer and PRINTORA download it; PRINTORA deletes it from the server one by one,
-- with a reason; who deleted it, when and why stays in the database).
--   * the file itself is on the server's disk (FILES_DIR, outside the site folder), named by the row id — never in the database;
--   * a row is never removed: deleting a file marks the row and the app removes the file from the disk;
--   * uploaded only while the order is «Yangi» or «Tasdiqlandi»; not deleted while it is being printed.
create table order_files (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references orders(id) on delete cascade,
  org_id         uuid not null references organizations(id),      -- put by the trigger: the order's customer
  file_name      text not null check (length(file_name) between 1 and 200),
  size_bytes     bigint not null check (size_bytes between 5 and 2147483648),
  uploaded_by    uuid not null references users(id),
  uploaded_at    timestamptz not null default now(),
  deleted_at     timestamptz,
  deleted_by     uuid references users(id),
  delete_reason  text check (delete_reason is null or length(btrim(delete_reason)) between 3 and 300),
  constraint order_files_delete_complete check ((deleted_at is null) = (deleted_by is null) and (deleted_at is null) = (delete_reason is null))
);
create index order_files_order_idx on order_files(order_id, uploaded_at);
create index order_files_recent_idx on order_files(uploaded_at desc);

create function check_order_file_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  select org_id, status into o from orders where id = new.order_id for update;
  if o.org_id is null then raise exception 'no such order'; end if;
  if o.status not in ('NEW', 'CONFIRMED') then
    raise exception 'a file is added only to a new or confirmed order' using errcode = 'check_violation', constraint = 'order_files_order_open';
  end if;
  if new.deleted_at is not null or new.deleted_by is not null or new.delete_reason is not null then
    raise exception 'a file cannot be added deleted';
  end if;
  if (select count(*) from order_files where order_id = new.order_id and deleted_at is null) >= 20 then
    raise exception 'too many files' using errcode = 'check_violation', constraint = 'order_files_per_order';
  end if;
  new.org_id := o.org_id;
  new.uploaded_at := now();
  return new;
end $$;
revoke all on function check_order_file_insert() from public;
create trigger order_files_check_insert before insert on order_files for each row execute function check_order_file_insert();

-- only deleted, once, in the name of the current user; never while the order is being printed
-- (not security definer: current_user must stay the caller — staff see every order, so the status is readable)
create function check_order_file_update() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.order_id, new.org_id, new.file_name, new.size_bytes, new.uploaded_by, new.uploaded_at)
     is distinct from (old.order_id, old.org_id, old.file_name, old.size_bytes, old.uploaded_by, old.uploaded_at)
     or old.deleted_at is not null then
    raise exception 'file % cannot be changed', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.deleted_by is distinct from app_user_id() then
    raise exception 'file % must be deleted in the name of the current user', old.id;
  end if;
  if (select status from orders where id = old.order_id) = 'PRINTING' then
    raise exception 'the file of an order being printed is not deleted' using errcode = 'check_violation', constraint = 'order_files_not_printing';
  end if;
  return new;
end $$;
revoke all on function check_order_file_update() from public;
create trigger order_files_check_update before update on order_files for each row execute function check_order_file_update();

alter table order_files enable row level security;
alter table order_files force row level security;
-- read: PRINTORA staff, or the customer of the order (the cabinet)
create policy order_files_select on order_files for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()) or current_user = 'printora_migrator');
-- add: PRINTORA staff, or the customer to its own order — always in one's own name
create policy order_files_insert on order_files for insert with check (
  current_user = 'printora_migrator'
  or (uploaded_by = app_user_id() and (app_is_internal()
      or (app_zone() = 'workspace' and exists (select 1 from orders o where o.id = order_id and o.org_id = app_org_id())))));
-- delete (mark): PRINTORA staff only
create policy order_files_update on order_files for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (app_is_internal() or current_user = 'printora_migrator');
grant select on order_files to printora_app;
grant insert (id, order_id, file_name, size_bytes, uploaded_by) on order_files to printora_app;
grant update (deleted_at, deleted_by, delete_reason) on order_files to printora_app;
