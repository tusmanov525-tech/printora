-- 070_contracts — PO 02.12.2026: «shartnoma kerak.... yuk xatini esa invoice bilan yopamiz....»
-- (proposal: a contract with a customer — one common text that the Owner edits once; the customer's requisites, the date
-- and the number are put in by the app; printed or saved as PDF; the customer sees it in the cabinet; numbers in order,
-- never repeated; every contract kept). The waybill is not made: the invoice covers it.
--   * contract_template: one row — the clauses (a setting, the same in test and real mode); the Owner changes it;
--   * contracts: one row per contract. The number (year + seq) and the text are put by the database (the text is a copy of
--     the template at that moment, so a later change of the template does not change a signed contract); the customer's
--     requisites are kept in the contract itself (the customer card stays as it is). Never deleted — only cancelled.
create table contract_template (
  id          smallint primary key default 1 check (id = 1),
  body        text not null check (length(body) between 50 and 20000),
  updated_by  uuid,                 -- plain uuid: the test database empties users with CASCADE
  updated_at  timestamptz not null default now()
);
alter table contract_template enable row level security;
alter table contract_template force row level security;
create policy contract_template_select on contract_template for select using (app_is_internal() or app_zone() = 'workspace' or current_user = 'printora_migrator');
create policy contract_template_update on contract_template for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
create policy contract_template_insert on contract_template for insert with check (current_user = 'printora_migrator');
grant select on contract_template to printora_app;
grant update (body, updated_by, updated_at) on contract_template to printora_app;

insert into contract_template(id, body) values (1, $tpl$1. SHARTNOMA PREDMETI
1.1. Sotuvchi Xaridorga o‘quv kitoblari va boshqa bosma mahsulotlarni (keyingi o‘rinlarda — «Mahsulot») yetkazib beradi, Xaridor esa uni qabul qilib, haqini to‘laydi.
1.2. Mahsulotning nomi, soni va narxi har bir buyurtma bo‘yicha Sotuvchi beradigan hisobda (invoice) ko‘rsatiladi. Imzolangan hisob ushbu shartnomaning ajralmas qismi hisoblanadi.

2. NARX VA TO‘LOV TARTIBI
2.1. Mahsulot narxi buyurtma berilgan kundagi Sotuvchining narxlar ro‘yxati bo‘yicha belgilanadi. Qabul qilingan buyurtmaning narxi keyin o‘zgarmaydi.
2.2. Xaridor to‘lovni naqd pul, bank o‘tkazmasi yoki plastik karta orqali amalga oshiradi.
2.3. Mahsulot haqi, agar tomonlar boshqacha kelishmagan bo‘lsa, Mahsulot topshirilgan kundan boshlab 30 (o‘ttiz) kun ichida to‘lanadi.

3. TOPSHIRISH VA QABUL QILISH
3.1. Mahsulot Sotuvchining omboridan olib ketiladi yoki Xaridor ko‘rsatgan manzilga yetkazib beriladi.
3.2. Mahsulot hisobga (invoice) Xaridor vakili imzo qo‘ygan paytdan boshlab topshirilgan hisoblanadi.
3.3. Sifatsiz yoki kam chiqqan Mahsulot haqida Xaridor uni olgan kundan boshlab 5 (besh) ish kuni ichida xabar beradi. Sotuvchi bunday Mahsulotni almashtirib beradi yoki haqini qaytaradi.

4. TOMONLARNING JAVOBGARLIGI
4.1. Majburiyatlar bajarilmagan yoki lozim darajada bajarilmagan hollarda tomonlar O‘zbekiston Respublikasi qonunchiligiga muvofiq javob beradi.
4.2. Yengib bo‘lmaydigan kuchlar (fors-major) holatlarida tomonlar javobgarlikdan ozod qilinadi.

5. NIZOLARNI HAL QILISH
5.1. Nizolar muzokaralar yo‘li bilan hal qilinadi. Kelishuvga erishilmasa, nizo qonunchilikda belgilangan tartibda sudda ko‘riladi.

6. YAKUNIY QOIDALAR
6.1. Shartnoma imzolangan kundan kuchga kiradi va unda ko‘rsatilgan muddatgacha amal qiladi.
6.2. Shartnomaga o‘zgartirish va qo‘shimchalar faqat yozma ravishda, tomonlarning imzosi bilan kiritiladi.
6.3. Shartnoma bir xil yuridik kuchga ega ikki nusxada, har bir tomon uchun bittadan tuziladi.$tpl$);

create table contracts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id),
  is_test         boolean not null,                       -- put by the trigger: the customer's flag
  year            smallint not null,                      -- put by the trigger: of signed_on
  seq             integer not null,                       -- put by the trigger: the next number of that year
  signed_on       date not null,
  valid_until     date not null,
  buyer_name      text not null check (length(buyer_name) between 2 and 200),
  buyer_inn       text check (buyer_inn is null or buyer_inn ~ '^[0-9]{9}$'),
  buyer_director  text check (buyer_director is null or length(buyer_director) between 2 and 120),
  buyer_address   text check (buyer_address is null or length(buyer_address) <= 300),
  buyer_phone     text check (buyer_phone is null or length(buyer_phone) <= 40),
  buyer_account   text check (buyer_account is null or buyer_account ~ '^[0-9]{20}$'),
  buyer_bank      text check (buyer_bank is null or length(buyer_bank) <= 150),
  buyer_mfo       text check (buyer_mfo is null or buyer_mfo ~ '^[0-9]{5}$'),
  body            text not null,                          -- put by the trigger: the template at this moment
  created_by      uuid not null references users(id),
  created_at      timestamptz not null default now(),
  cancelled_at    timestamptz,
  cancelled_by    uuid references users(id),
  cancel_reason   text check (cancel_reason is null or length(cancel_reason) between 3 and 300),
  constraint contracts_number_once unique (is_test, year, seq),
  constraint contracts_valid_range check (valid_until >= signed_on and valid_until <= signed_on + 1830),
  constraint contracts_cancel_complete check ((cancelled_at is null) = (cancelled_by is null) and (cancelled_at is null) = (cancel_reason is null))
);
create index contracts_org_idx on contracts(org_id, created_at desc);

-- the number, the text and the test flag come from the database; test and real apart
create function check_contract_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare org_test boolean;
begin
  select is_test into org_test from organizations where id = new.org_id;
  if org_test is null then raise exception 'no such customer'; end if;
  if (select is_test from users where id = new.created_by) is distinct from org_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'contracts_test_data_separation';
  end if;
  if new.cancelled_at is not null or new.cancelled_by is not null or new.cancel_reason is not null then
    raise exception 'a contract cannot be created cancelled';
  end if;
  new.is_test := org_test;
  new.year := extract(year from new.signed_on)::smallint;
  perform pg_advisory_xact_lock(hashtext('contracts:' || new.year || ':' || org_test));
  select coalesce(max(seq), 0) + 1 into new.seq from contracts where year = new.year and is_test = org_test;
  select body into new.body from contract_template where id = 1;
  if new.body is null then raise exception 'the contract text is missing'; end if;
  return new;
end $$;
revoke all on function check_contract_insert() from public;
create trigger contracts_check_insert before insert on contracts for each row execute function check_contract_insert();

-- only cancelled, once, in the name of the current user
create function check_contract_update() returns trigger language plpgsql as $$
begin
  if (new.org_id, new.is_test, new.year, new.seq, new.signed_on, new.valid_until, new.buyer_name, new.buyer_inn, new.buyer_director,
      new.buyer_address, new.buyer_phone, new.buyer_account, new.buyer_bank, new.buyer_mfo, new.body, new.created_by, new.created_at)
     is distinct from
     (old.org_id, old.is_test, old.year, old.seq, old.signed_on, old.valid_until, old.buyer_name, old.buyer_inn, old.buyer_director,
      old.buyer_address, old.buyer_phone, old.buyer_account, old.buyer_bank, old.buyer_mfo, old.body, old.created_by, old.created_at)
     or old.cancelled_at is not null then
    raise exception 'contract % cannot be edited', old.id;
  end if;
  if current_user <> 'printora_migrator' and new.cancelled_by is distinct from app_user_id() then
    raise exception 'contract % must be cancelled in the name of the current user', old.id;
  end if;
  return new;
end $$;
create trigger contracts_check_update before update on contracts for each row execute function check_contract_update();

alter table contracts enable row level security;
alter table contracts force row level security;
-- read: PRINTORA staff, or the customer it was made with (the cabinet)
create policy contracts_select on contracts for select
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()) or current_user = 'printora_migrator');
create policy contracts_insert on contracts for insert with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy contracts_update on contracts for update using (app_is_internal() or current_user = 'printora_migrator') with check (app_is_internal() or current_user = 'printora_migrator');
grant select on contracts to printora_app;
grant insert (org_id, signed_on, valid_until, buyer_name, buyer_inn, buyer_director, buyer_address, buyer_phone, buyer_account, buyer_bank, buyer_mfo, created_by) on contracts to printora_app;
grant update (cancelled_at, cancelled_by, cancel_reason) on contracts to printora_app;
