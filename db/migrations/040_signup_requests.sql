-- 040_signup_requests — PO decision 29.11.2026: a new customer signs up on the site, «B variant» — the request waits
-- until PRINTORA approves it in «Mijozlar»; only then the organisation and its account are created (customers.register).
--   * a visitor (not signed in) sends: phone, name, organisation, type, address, note — nothing else is created;
--   * limits: at most 3 requests a day per phone and 10 per source; one waiting request per phone;
--   * a number that already has an account is told to sign in instead;
--   * the phone is proven later, at sign-in (the login code reaches only the Telegram account that shared that number);
--   * staff see, approve (choosing the order prefix) or reject with a reason; nothing is ever deleted.

create table signup_requests (
  id            uuid primary key default gen_random_uuid(),
  phone         text not null check (phone ~ '^\+998[0-9]{9}$'),
  full_name     text not null check (length(btrim(full_name)) between 2 and 120),
  org_name      text not null check (length(btrim(org_name)) between 2 and 200),
  org_type      text not null check (org_type in ('CENTER', 'SCHOOL', 'TUTOR')),
  address       text check (address is null or length(address) <= 300),
  note          text check (note is null or length(note) <= 500),
  status        text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  source        text,
  is_test       boolean not null,
  created_at    timestamptz not null default now(),
  decided_by    uuid references users(id),
  decided_at    timestamptz,
  reject_reason text check (reject_reason is null or length(reject_reason) between 3 and 500),
  org_id        uuid references organizations(id),
  constraint signup_requests_decided check (
    (status = 'PENDING' and decided_by is null and decided_at is null and org_id is null and reject_reason is null)
    or (status = 'APPROVED' and decided_by is not null and decided_at is not null and org_id is not null)
    or (status = 'REJECTED' and decided_by is not null and decided_at is not null and reject_reason is not null))
);
create unique index signup_requests_one_pending on signup_requests(phone) where status = 'PENDING';
create index signup_requests_status_idx on signup_requests(status, created_at desc);

alter table signup_requests enable row level security;
alter table signup_requests force row level security;
create policy signup_requests_select on signup_requests for select using (app_is_internal() or current_user = 'printora_migrator');
create policy signup_requests_update on signup_requests for update using (app_is_internal()) with check (app_is_internal() and decided_by = app_user_id());
create policy signup_requests_migrator on signup_requests for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on signup_requests to printora_app;
grant update (status, decided_by, decided_at, reject_reason, org_id) on signup_requests to printora_app;

-- the only way in for a visitor; returns ok | exists | pending | rate_limited
create function signup_submit(p_phone text, p_name text, p_org text, p_type text, p_address text, p_note text, p_source text, p_is_test boolean)
  returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app_zone() is distinct from 'auth' then raise exception 'auth zone only'; end if;
  perform pg_advisory_xact_lock(hashtextextended('signup:' || p_phone, 0));
  if (select count(*) from signup_requests where phone = p_phone and created_at > now() - interval '24 hours') >= 3
     or (select count(*) from signup_requests where source is not distinct from p_source and created_at > now() - interval '24 hours') >= 10 then
    return 'rate_limited';
  end if;
  if exists (select 1 from users u where u.phone = p_phone and u.status = 'ACTIVE'
             and (exists (select 1 from memberships m where m.user_id = u.id) or exists (select 1 from internal_roles r where r.user_id = u.id))) then
    return 'exists';
  end if;
  if exists (select 1 from signup_requests where phone = p_phone and status = 'PENDING') then return 'pending'; end if;
  insert into signup_requests(phone, full_name, org_name, org_type, address, note, source, is_test)
    values (p_phone, btrim(p_name), btrim(p_org), p_type, nullif(btrim(coalesce(p_address, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), p_source, p_is_test);
  return 'ok';
end $$;
revoke all on function signup_submit(text, text, text, text, text, text, text, boolean) from public;
grant execute on function signup_submit(text, text, text, text, text, text, text, boolean) to printora_app;

-- who hears about a new request: active staff who may register customers (or the Owner), with a staff Telegram link
create function signup_staff_chats() returns setof bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct l.chat_id
    from internal_roles r join users u on u.id = r.user_id join staff_positions p on p.id = r.position_id
    join telegram_links l on l.user_id = r.user_id and l.org_id is null
   where u.status = 'ACTIVE' and (p.is_owner or 'customers.register' = any(p.permissions))
$$;
revoke all on function signup_staff_chats() from public;
grant execute on function signup_staff_chats() to printora_app;
