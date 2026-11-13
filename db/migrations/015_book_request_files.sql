-- 015_book_request_files — big PDFs never come to the PRINTORA site (PO decisions 13.11.2026):
--   «Kuniga 10 ta va navbatda 20 ta degan sonlar menga mos. Lekin mijoz bot'dan PDF yuborsa, bizning saytimizga
--    kitob nomi kelsin xolos. Fayli esa masalan, Printora kitoblar uchun bot'ga kelsin... ayrim kitoblar 300-400 mb
--    bo'lishi mumkin.»
--   * the bot forwards the customer's PDF to PRINTORA's private Telegram files chat ("Printora kitoblar");
--     the site keeps only the book (file) name, size, comment and the link to that forwarded message;
--   * limits per customer organisation: at most 10 PDFs per day and at most 20 requests waiting (NEW);
--   * the files chat is chosen by a PRINTORA staff member sending /printora_fayllar in that chat.

alter table book_requests
  add column files_chat_id    bigint,
  add column files_message_id bigint;

-- bot settings (only the files chat for now); staff read, the bot writes through the function below
create table telegram_settings (
  key         text primary key check (key in ('files_chat')),
  value       text not null,
  updated_by  uuid references users(id),
  updated_at  timestamptz not null default now()
);
alter table telegram_settings enable row level security;
alter table telegram_settings force row level security;
create policy telegram_settings_select on telegram_settings for select using (app_is_internal());
create policy telegram_settings_write on telegram_settings for all
  using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on telegram_settings to printora_app;

-- /printora_fayllar sent in a group or channel: accepted only from a Telegram user linked as PRINTORA staff (013)
create function telegram_set_files_chat(p_from bigint, p_chat bigint) returns boolean
  language plpgsql security definer set search_path = public, pg_temp as $$
declare staff uuid;
begin
  select tl.user_id into staff from telegram_links tl where tl.chat_id = p_from and tl.org_id is null limit 1;
  if staff is null then return false; end if;
  insert into telegram_settings(key, value, updated_by) values ('files_chat', p_chat::text, staff)
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into audit_log(actor_user_id, zone, action, entity, entity_id, details)
    values (staff, 'auth', 'telegram.files_chat', 'telegram_settings', 'files_chat', jsonb_build_object('chat', p_chat));
  return true;
end $$;
revoke all on function telegram_set_files_chat(bigint, bigint) from public;
grant execute on function telegram_set_files_chat(bigint, bigint) to printora_app;

-- the request function now applies the limits and tells the bot where to forward the file
drop function telegram_book_request(bigint, text, text, int, text);
create function telegram_book_request(p_chat bigint, p_file_id text, p_name text, p_size bigint, p_comment text)
  returns table(result text, request_id uuid, org_name text, staff_chats bigint[], files_chat bigint)
  language plpgsql security definer set search_path = public, pg_temp as $$
declare l record; rid uuid; today int; waiting int;
begin
  select tl.user_id, tl.org_id into l from telegram_links tl
   where tl.chat_id = p_chat and tl.org_id is not null order by tl.created_at desc limit 1;
  if not found then return query select 'not_linked', null::uuid, null::text, null::bigint[], null::bigint; return; end if;
  perform pg_advisory_xact_lock(hashtextextended('book_request:' || l.org_id::text, 0));
  select count(*) into today from book_requests
   where org_id = l.org_id and (created_at at time zone 'Asia/Tashkent')::date = (now() at time zone 'Asia/Tashkent')::date;
  select count(*) into waiting from book_requests where org_id = l.org_id and status = 'NEW';
  if waiting >= 20 then return query select 'queue_limit', null::uuid, null::text, null::bigint[], null::bigint; return; end if;
  if today >= 10 then return query select 'daily_limit', null::uuid, null::text, null::bigint[], null::bigint; return; end if;
  insert into book_requests(org_id, user_id, tg_file_id, file_name, file_size, comment)
    values (l.org_id, l.user_id, p_file_id, left(p_name, 300), least(p_size, 2147483647)::int,
            left(nullif(btrim(coalesce(p_comment, '')), ''), 1000))
    returning id into rid;
  insert into audit_log(actor_user_id, org_id, zone, action, entity, entity_id, details)
    values (l.user_id, l.org_id, 'auth', 'book_request.create', 'book_request', rid::text, jsonb_build_object('file', left(p_name, 300)));
  return query select 'ok', rid, (select g.name from organizations g where g.id = l.org_id),
    array(select distinct t.chat_id from telegram_links t where t.org_id is null),
    (select s.value::bigint from telegram_settings s where s.key = 'files_chat');
end $$;
revoke all on function telegram_book_request(bigint, text, text, bigint, text) from public;
grant execute on function telegram_book_request(bigint, text, text, bigint, text) to printora_app;

-- after forwarding, the bot records where the file now lives (only for a request without that link yet)
create function telegram_book_request_forwarded(p_request uuid, p_chat bigint, p_message bigint) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update book_requests set files_chat_id = p_chat, files_message_id = p_message
   where id = p_request and files_message_id is null and status = 'NEW';
end $$;
revoke all on function telegram_book_request_forwarded(uuid, bigint, bigint) from public;
grant execute on function telegram_book_request_forwarded(uuid, bigint, bigint) to printora_app;

-- the decision trigger (014) now also allows the one non-decision update: recording the forwarded file link
create or replace function check_book_request_decision() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare owner uuid;
begin
  if new.status = old.status then
    if (new.org_id, new.user_id, new.tg_file_id, new.file_name, new.file_size, new.comment, new.book_id,
        new.decision_note, new.decided_by, new.decided_at)
       is distinct from (old.org_id, old.user_id, old.tg_file_id, old.file_name, old.file_size, old.comment, old.book_id,
        old.decision_note, old.decided_by, old.decided_at)
       or old.files_message_id is not null then
      raise exception 'book request %: only the forwarded file link can be added, once', old.id;
    end if;
    return new;
  end if;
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
