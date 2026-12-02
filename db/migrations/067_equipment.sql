-- 067_equipment — PO 02.12.2026: «Ha, shuni qil» (proposal: a list of the machines — printers, cutters, binders — each with
-- «every N days a service»; on that day «Bugungi ishlar» and the Owner's Telegram report remind; «Bajarildi» sets the next
-- one; «Buzildi» / «Tuzatildi» with the reason and the repair cost (the cost can go to «Moliya» as an expense); the history
-- of each machine; only those with production rights).
--   * equipment: the list (a setting, the same in test and real mode); never deleted — stopped;
--   * equipment_events: what happened (service, breakdown, repair) — test and real apart; the state (last service, broken)
--     is read from them; a repair cost may point to the «Chiqim» entry it wrote.
create table equipment (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (length(btrim(name)) between 2 and 60),
  service_every_days  smallint check (service_every_days is null or service_every_days between 1 and 365),  -- null: no regular service
  service_note        text check (service_note is null or length(service_note) <= 200),                    -- what the service is
  starts_on           date not null,         -- counting the first service from here
  is_active           boolean not null default true,
  created_by          uuid,                  -- plain uuid: the test database empties users with CASCADE
  created_at          timestamptz not null default now(),
  updated_by          uuid,
  updated_at          timestamptz not null default now()
);
create unique index equipment_name on equipment(lower(btrim(name)));

create table equipment_events (
  id                bigint generated always as identity primary key,
  equipment_id      uuid not null references equipment(id),
  kind              text not null check (kind in ('SERVICE', 'BREAKDOWN', 'REPAIRED')),
  event_date        date not null,
  note              text check (note is null or length(note) <= 500),
  cost_tiyin        bigint check (cost_tiyin is null or (cost_tiyin > 0 and cost_tiyin <= 9000000000000000)),
  finance_entry_id  bigint references finance_entries(id),
  is_test           boolean not null,
  created_by        uuid not null references users(id),
  created_at        timestamptz not null default now(),
  constraint equipment_events_breakdown_note check (kind <> 'BREAKDOWN' or length(btrim(coalesce(note, ''))) >= 3),
  constraint equipment_events_cost check (kind <> 'BREAKDOWN' or cost_tiyin is null),
  constraint equipment_events_finance check (finance_entry_id is null or cost_tiyin is not null)
);
create index equipment_events_by_machine on equipment_events(equipment_id, is_test, event_date desc, id desc);

-- a new event: not in the future; test/real the same as its author (like finance_entries)
create function check_equipment_event_insert() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare author_test boolean;
begin
  if new.event_date > (now() at time zone 'Asia/Tashkent')::date then
    raise exception 'event date is in the future' using errcode = 'check_violation', constraint = 'equipment_events_not_future';
  end if;
  select is_test into author_test from users where id = new.created_by;
  if author_test is distinct from new.is_test then
    raise exception 'test and real data cannot be mixed' using errcode = 'check_violation', constraint = 'equipment_events_test_data_separation';
  end if;
  return new;
end $$;
revoke all on function check_equipment_event_insert() from public;
create trigger equipment_events_check_insert before insert on equipment_events for each row execute function check_equipment_event_insert();

alter table equipment enable row level security;
alter table equipment force row level security;
alter table equipment_events enable row level security;
alter table equipment_events force row level security;
create policy equipment_select on equipment for select using (app_is_internal() or current_user = 'printora_migrator');
create policy equipment_insert on equipment for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id() and updated_by = app_user_id()));
create policy equipment_update on equipment for update using (app_is_internal() or current_user = 'printora_migrator')
  with check (current_user = 'printora_migrator' or (app_is_internal() and updated_by = app_user_id()));
create policy equipment_events_select on equipment_events for select using (app_is_internal() or current_user = 'printora_migrator');
create policy equipment_events_insert on equipment_events for insert
  with check (current_user = 'printora_migrator' or (app_is_internal() and created_by = app_user_id()));
grant select, insert on equipment to printora_app;
grant update (name, service_every_days, service_note, is_active, updated_by, updated_at) on equipment to printora_app;
grant select, insert on equipment_events to printora_app;   -- history is never changed
