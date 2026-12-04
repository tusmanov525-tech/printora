-- 071_contract_accept — PO 04.12.2026: «Shartnomani birinchi marta kirib, biz bilan ishlayotganda shartnomani majburiy
-- tasdiqlatish kerak.... Bu asosan doimiy korporativ mijozlar uchun bo'lishi kerak.... Ular bot'dan bo'lsa ham shartnomani
-- tasdiqlayman desa bo'ldi.....»
--   * a contract PRINTORA made with a customer waits for the customer's «Tasdiqlayman» — in the cabinet or with a Telegram
--     button; until then that customer cannot place a new order (customers without a contract are not affected);
--   * who, when and how (cabinet / Telegram) is kept in the contract; accepted once; a cancelled contract cannot be accepted.
alter table contracts
  add column accepted_at  timestamptz,
  add column accepted_by  uuid references users(id),
  add column accepted_via text check (accepted_via in ('CABINET', 'TELEGRAM')),
  add constraint contracts_accept_complete check ((accepted_at is null) = (accepted_by is null) and (accepted_at is null) = (accepted_via is null));

create or replace function check_contract_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare org_test boolean;
begin
  select is_test into org_test from organizations where id = new.org_id;
  if org_test is null then raise exception 'no such customer'; end if;
  if (select is_test from users where id = new.created_by) is distinct from org_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'contracts_test_data_separation';
  end if;
  if new.cancelled_at is not null or new.cancelled_by is not null or new.cancel_reason is not null
     or new.accepted_at is not null or new.accepted_by is not null or new.accepted_via is not null then
    raise exception 'a contract starts neither cancelled nor accepted';
  end if;
  new.is_test := org_test;
  new.year := extract(year from new.signed_on)::smallint;
  perform pg_advisory_xact_lock(hashtext('contracts:' || new.year || ':' || org_test));
  select coalesce(max(seq), 0) + 1 into new.seq from contracts where year = new.year and is_test = org_test;
  select body into new.body from contract_template where id = 1;
  if new.body is null then raise exception 'the contract text is missing'; end if;
  return new;
end $$;

-- the contract itself never changes; cancelled once (staff, in their own name); accepted once (only by the functions below)
create or replace function check_contract_update() returns trigger language plpgsql as $$
begin
  if (new.org_id, new.is_test, new.year, new.seq, new.signed_on, new.valid_until, new.buyer_name, new.buyer_inn, new.buyer_director,
      new.buyer_address, new.buyer_phone, new.buyer_account, new.buyer_bank, new.buyer_mfo, new.body, new.created_by, new.created_at)
     is distinct from
     (old.org_id, old.is_test, old.year, old.seq, old.signed_on, old.valid_until, old.buyer_name, old.buyer_inn, old.buyer_director,
      old.buyer_address, old.buyer_phone, old.buyer_account, old.buyer_bank, old.buyer_mfo, old.body, old.created_by, old.created_at)
     or (old.cancelled_at is not null and (new.cancelled_at, new.cancelled_by, new.cancel_reason) is distinct from (old.cancelled_at, old.cancelled_by, old.cancel_reason))
     or (old.accepted_at is not null and (new.accepted_at, new.accepted_by, new.accepted_via) is distinct from (old.accepted_at, old.accepted_by, old.accepted_via)) then
    raise exception 'contract % cannot be edited', old.id;
  end if;
  if old.cancelled_at is not null and old.accepted_at is null and new.accepted_at is not null then
    raise exception 'a cancelled contract cannot be accepted';
  end if;
  if current_user <> 'printora_migrator' then
    if old.cancelled_at is null and new.cancelled_at is not null and new.cancelled_by is distinct from app_user_id() then
      raise exception 'contract % must be cancelled in the name of the current user', old.id;
    end if;
    if old.accepted_at is null and new.accepted_at is not null then
      raise exception 'a contract is accepted only by the customer';
    end if;
  end if;
  return new;
end $$;

-- in the cabinet: a member of the customer, as themself
create function contract_accept_cabinet(p_contract uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare c record;
begin
  if app_zone() is distinct from 'workspace' or app_user_id() is null then raise exception 'workspace zone only'; end if;
  select id, org_id, cancelled_at, accepted_at into c from contracts where id = p_contract for update;
  if not found or c.org_id is distinct from app_org_id()
     or not exists (select 1 from memberships m where m.org_id = c.org_id and m.user_id = app_user_id()) then return 'denied'; end if;
  if c.cancelled_at is not null then return 'cancelled'; end if;
  if c.accepted_at is not null then return 'already'; end if;
  update contracts set accepted_at = now(), accepted_by = app_user_id(), accepted_via = 'CABINET' where id = p_contract;
  return 'ok';
end $$;
revoke all on function contract_accept_cabinet(uuid) from public;
grant execute on function contract_accept_cabinet(uuid) to printora_app;

-- with the Telegram button: a chat linked to that customer (013), in the name of the linked person
create function contract_accept_telegram(p_chat bigint, p_contract uuid) returns text
  language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; who uuid;
begin
  if app_zone() is distinct from 'auth' then raise exception 'auth zone only'; end if;
  select id, org_id, cancelled_at, accepted_at into c from contracts where id = p_contract for update;
  if not found then return 'denied'; end if;
  select l.user_id into who from telegram_links l
    join memberships m on m.user_id = l.user_id and m.org_id = l.org_id
   where l.chat_id = p_chat and l.org_id = c.org_id limit 1;
  if who is null then return 'denied'; end if;
  if c.cancelled_at is not null then return 'cancelled'; end if;
  if c.accepted_at is not null then return 'already'; end if;
  update contracts set accepted_at = now(), accepted_by = who, accepted_via = 'TELEGRAM' where id = p_contract;
  return 'ok';
end $$;
revoke all on function contract_accept_telegram(bigint, uuid) from public;
grant execute on function contract_accept_telegram(bigint, uuid) to printora_app;

-- for the staff who made a contract: the customer's linked Telegram chats (where the «Tasdiqlayman» button goes)
create function contract_customer_chats(p_contract uuid) returns setof bigint
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct l.chat_id from contracts c
    join telegram_links l on l.org_id = c.org_id
    join memberships m on m.user_id = l.user_id and m.org_id = l.org_id
   where c.id = p_contract and app_is_internal() and c.cancelled_at is null and c.accepted_at is null
$$;
revoke all on function contract_customer_chats(uuid) from public;
grant execute on function contract_customer_chats(uuid) to printora_app;

-- who hears that a customer accepted: the staff member who made the contract and the Owner (staff Telegram links);
-- answered only right after the acceptance, so nothing else can be read through it
create function contract_accepted_notice(p_contract uuid) returns table(chat_id bigint, year smallint, seq int, buyer_name text, org_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct l.chat_id, c.year, c.seq, c.buyer_name, c.org_id
    from contracts c
    join internal_roles r on true
    join users u on u.id = r.user_id and u.status = 'ACTIVE'
    join staff_positions p on p.id = r.position_id
    join telegram_links l on l.user_id = r.user_id and l.org_id is null
   where c.id = p_contract and app_zone() = 'auth' and c.accepted_at > now() - interval '2 minutes'
     and (r.user_id = c.created_by or p.is_owner)
$$;
revoke all on function contract_accepted_notice(uuid) from public;
grant execute on function contract_accepted_notice(uuid) to printora_app;
