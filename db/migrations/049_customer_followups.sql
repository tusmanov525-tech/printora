-- 049_customer_followups — PO 30.11.2026: «Ha, shuni qil» (proposal: a list of regular customers who went quiet — used to
-- order every N days and now it has been much longer; staff call them and write down what was said).
--   * the list itself is computed from orders (nothing stored); this table keeps the calls: who, when, what the customer said;
--   * never edited or deleted; PRINTORA staff only; test and real data never mix (same as the customer).

create table customer_followups (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references organizations(id),
  note        text not null check (length(btrim(note)) between 3 and 500),
  is_test     boolean not null,
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now()
);
create index customer_followups_org_idx on customer_followups(org_id, id desc);

alter table customer_followups enable row level security;
alter table customer_followups force row level security;
create policy customer_followups_select on customer_followups for select using (app_is_internal() or current_user = 'printora_migrator');
create policy customer_followups_insert on customer_followups for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
grant select, insert on customer_followups to printora_app;

create function check_customer_followup() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare org_test boolean; author_test boolean;
begin
  select is_test into org_test from organizations where id = new.org_id;
  select is_test into author_test from users where id = new.created_by;
  if org_test is distinct from new.is_test or author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'customer_followups_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_customer_followup() from public;
create trigger customer_followups_check before insert on customer_followups for each row execute function check_customer_followup();
