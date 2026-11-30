-- 056_complaints — PO 30.11.2026: «Ha, shuni qil» (proposal: a customer reports a problem with delivered books; PRINTORA
-- decides — reprint (as brak, 051), pay back into the customer's advance (054), or refuse with a reason; the customer is told).
--   * the customer writes it from a delivered order of its own (book, copies, what is wrong); staff can write one too;
--   * a decision is made once; a reprint is marked done when printed again;
--   * «pay back» is a CREDIT row of the advance: it adds to what the advance holds but is no money in the cash boxes.

-- 054's advance gets a third kind: CREDIT (compensation) — no payment method, not counted in the cash boxes
alter table customer_advances drop constraint customer_advances_kind_check;
alter table customer_advances add constraint customer_advances_kind_check check (kind in ('IN', 'REFUND', 'CREDIT'));
alter table customer_advances alter column method drop not null;
alter table customer_advances add constraint customer_advances_method_kind check ((kind = 'CREDIT') = (method is null));

create or replace function advance_left(p_org uuid) returns bigint language sql stable as $$
  select coalesce((select sum(case when kind = 'REFUND' then -amount_tiyin else amount_tiyin end) from customer_advances where org_id = p_org and voided_at is null), 0)
       - coalesce((select sum(amount_tiyin) from payments where org_id = p_org and method = 'ADVANCE' and voided_at is null), 0)
$$;

create table complaints (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references organizations(id),
  order_id           uuid not null references orders(id),
  book_id            uuid not null references books(id),
  title              text not null,
  qty                int not null check (qty between 1 and 10000),
  body               text not null check (length(btrim(body)) between 3 and 1000),
  via                text not null check (via in ('SITE', 'STAFF')),
  status             text not null default 'OPEN' check (status in ('OPEN', 'REPRINT', 'COMPENSATED', 'REJECTED')),
  decision_note      text check (decision_note is null or length(decision_note) <= 500),
  compensation_tiyin bigint check (compensation_tiyin is null or compensation_tiyin > 0),
  defect_id          bigint references production_defects(id),
  advance_id         bigint references customer_advances(id),
  reprint_done_at    timestamptz,
  decided_by         uuid references users(id),
  decided_at         timestamptz,
  is_test            boolean not null,
  created_by         uuid not null references users(id),
  created_at         timestamptz not null default now(),
  constraint complaints_decided check ((status = 'OPEN') = (decided_at is null)),
  constraint complaints_reject_reason check (status <> 'REJECTED' or length(btrim(coalesce(decision_note, ''))) >= 3),
  constraint complaints_compensation check ((status = 'COMPENSATED') = (compensation_tiyin is not null)),
  constraint complaints_reprint_done check (reprint_done_at is null or status = 'REPRINT')
);
create index complaints_open_idx on complaints(is_test, status, created_at);
create index complaints_order_idx on complaints(order_id);

alter table complaints enable row level security;
alter table complaints force row level security;
create policy complaints_select on complaints for select
  using (app_is_internal() or current_user = 'printora_migrator' or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy complaints_insert on complaints for insert
  with check (current_user = 'printora_migrator'
              or (app_is_internal() and created_by = app_user_id())
              or (app_zone() = 'workspace' and org_id = app_org_id() and created_by = app_user_id()));
create policy complaints_update on complaints for update using (app_is_internal()) with check (app_is_internal());
grant select, insert on complaints to printora_app;
grant update (status, decision_note, compensation_tiyin, defect_id, advance_id, reprint_done_at, decided_by, decided_at) on complaints to printora_app;

-- a complaint belongs to a delivered order of the same customer, about a book on it, for no more copies than were ordered
create function check_complaint() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; q int;
begin
  select r.org_id, r.status, g.is_test into o from orders r join organizations g on g.id = r.org_id where r.id = new.order_id;
  if not found or o.org_id <> new.org_id or o.is_test <> new.is_test then
    raise exception 'complaint does not match its order' using errcode = 'check_violation', constraint = 'complaints_order_match';
  end if;
  if o.status <> 'DELIVERED' then
    raise exception 'only a delivered order' using errcode = 'check_violation', constraint = 'complaints_delivered_only';
  end if;
  select sum(quantity) into q from order_items where order_id = new.order_id and book_id = new.book_id;
  if q is null or new.qty > q then
    raise exception 'book not on the order or too many copies' using errcode = 'check_violation', constraint = 'complaints_line';
  end if;
  if new.status <> 'OPEN' then raise exception 'a complaint starts open'; end if;
  return new;
end $$;
revoke all on function check_complaint() from public;
create trigger complaints_check before insert on complaints for each row execute function check_complaint();
