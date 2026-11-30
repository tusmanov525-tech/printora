-- 051_production_defects — PO 30.11.2026: «Ha, shuni qil» (proposal: record books that came out spoiled (brak) — how many,
-- at which stage, why; the paper for them leaves the warehouse; the loss is counted in the order's profit and in the reports).
--   * one row per record; a wrong one is voided with a reason (never deleted or edited), its paper move is voided with it;
--   * cost = the material cost of one copy (the book's recipe) × copies, fixed when written;
--   * PRINTORA staff only; test and real data never mix (same as the order).

create table production_defects (
  id             bigint generated always as identity primary key,
  order_id       uuid not null references orders(id),
  book_id        uuid not null references books(id),
  title          text not null,
  stage          text not null check (stage in ('PRINT', 'COVER', 'BIND', 'CUT')),
  qty            int not null check (qty between 1 and 10000),
  reason         text not null check (length(btrim(reason)) between 3 and 500),
  cost_tiyin     bigint not null check (cost_tiyin >= 0 and cost_tiyin <= 9000000000000000),
  paper_move_id  bigint references wh_moves(id),
  is_test        boolean not null,
  created_by     uuid not null references users(id),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references users(id),
  void_reason    text,
  constraint production_defects_void_complete check (coalesce(
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null and length(btrim(void_reason)) >= 3 and length(void_reason) <= 500), false))
);
create index production_defects_order_idx on production_defects(order_id);
create index production_defects_day_idx on production_defects(is_test, created_at desc) where voided_at is null;

alter table production_defects enable row level security;
alter table production_defects force row level security;
create policy production_defects_select on production_defects for select using (app_is_internal() or current_user = 'printora_migrator');
create policy production_defects_insert on production_defects for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
create policy production_defects_update on production_defects for update using (app_is_internal()) with check (app_is_internal());
grant select, insert on production_defects to printora_app;
grant update (voided_at, voided_by, void_reason) on production_defects to printora_app;

create function check_production_defect() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o_test boolean; author_test boolean;
begin
  if new.voided_at is not null then raise exception 'a defect record cannot be created already voided'; end if;
  select g.is_test into o_test from orders o join organizations g on g.id = o.org_id where o.id = new.order_id;
  select is_test into author_test from users where id = new.created_by;
  if o_test is distinct from new.is_test or author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'production_defects_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_production_defect() from public;
create trigger production_defects_check before insert on production_defects for each row execute function check_production_defect();
