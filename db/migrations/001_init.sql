-- PRINTORA — Kitob buyurtmalari v0.1
-- 001_init: identity, customers, books catalogue, orders schema, audit.
-- Runs as printora_migrator (table owner). Runtime role printora_app is NOT owner,
-- NOT superuser, NOT BYPASSRLS (D-24 / SEC-01). Every tenant table has RLS + FORCE RLS
-- (SEC-02, SEC-03). Tenant context comes only from transaction-local settings
-- set by withContext() in src/lib/db.ts (SEC-04).

-- ---------- context helpers ----------
create function app_org_id() returns uuid
  language sql stable as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;

create function app_user_id() returns uuid
  language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function app_zone() returns text
  language sql stable as $$ select coalesce(nullif(current_setting('app.zone', true), ''), 'none') $$;

create function app_is_internal() returns boolean
  language sql stable as $$ select app_zone() = 'internal' $$;

-- ---------- users (global identity; D-07, D-08) ----------
create table users (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null unique check (phone ~ '^\+998[0-9]{9}$'),
  full_name   text not null check (length(full_name) between 2 and 120),
  status      text not null default 'ACTIVE' check (status in ('ACTIVE', 'BLOCKED')),
  is_test     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------- PRINTORA internal roles (D-64 role dictionary) ----------
create table internal_roles (
  user_id     uuid primary key references users(id) on delete cascade,
  role        text not null check (role in ('PLATFORM_OWNER', 'PRINTORA_ADMIN')),
  granted_at  timestamptz not null default now(),
  granted_by  uuid references users(id)
);

-- ---------- customer organisations (tenants) ----------
-- org_type: v0.1 registers CENTER only in the UI; SCHOOL/TUTOR allowed by the schema
-- as a replaceable default (D-29/D-31 are PROPOSED DEFAULT).
create table organizations (
  id             uuid primary key default gen_random_uuid(),
  org_type       text not null default 'CENTER' check (org_type in ('CENTER', 'SCHOOL', 'TUTOR')),
  name           text not null check (length(name) between 2 and 200),
  contact_phone  text check (contact_phone is null or contact_phone ~ '^\+998[0-9]{9}$'),
  address        text check (address is null or length(address) <= 300),
  status         text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED')),
  is_test        boolean not null default false,
  created_at     timestamptz not null default now(),
  created_by     uuid references users(id)
);

create table memberships (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  org_id      uuid not null references organizations(id) on delete cascade,
  role        text not null check (role in ('OWNER', 'ADMIN')),
  created_at  timestamptz not null default now(),
  unique (user_id, org_id)
);
create index memberships_org_idx on memberships(org_id);

-- ---------- auth (server-only tables, not tenant data) ----------
create table otp_challenges (
  id           uuid primary key default gen_random_uuid(),
  phone        text not null,
  code_hash    text not null,
  expires_at   timestamptz not null,
  attempts     int not null default 0,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index otp_phone_idx on otp_challenges(phone, created_at desc);

create table sessions (
  id             uuid primary key default gen_random_uuid(),
  token_hash     text not null unique,
  user_id        uuid not null references users(id) on delete cascade,
  active_org_id  uuid references organizations(id) on delete set null,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  revoked_at     timestamptz
);
create index sessions_user_idx on sessions(user_id);

-- ---------- books catalogue (PRINTORA data, not tenant-owned) ----------
-- Money is stored in tiyin (bigint), UZS base currency (D-61).
create table books (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(title) between 2 and 200),
  subject      text not null check (length(subject) between 2 and 80),
  level        text check (level is null or length(level) <= 40),
  description  text check (description is null or length(description) <= 2000),
  pages        int check (pages is null or pages between 1 and 2000),
  price_tiyin  bigint not null check (price_tiyin >= 0),
  is_active    boolean not null default true,
  is_test      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references users(id)
);

-- Versioned price history (D-37). A new row on every price change; never updated.
create table book_prices (
  id           bigserial primary key,
  book_id      uuid not null references books(id) on delete cascade,
  price_tiyin  bigint not null check (price_tiyin >= 0),
  valid_from   timestamptz not null default now(),
  set_by       uuid references users(id)
);
create index book_prices_book_idx on book_prices(book_id, valid_from desc);

-- ---------- orders (tenant-owned; UI arrives in step 2) ----------
create table orders (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id),
  number        bigserial unique,
  status        text not null default 'NEW'
                check (status in ('NEW', 'CONFIRMED', 'PRINTING', 'READY', 'DELIVERED', 'CANCELLED')),
  total_tiyin   bigint not null default 0 check (total_tiyin >= 0),
  note          text check (note is null or length(note) <= 1000),
  created_by    uuid references users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index orders_org_idx on orders(org_id, created_at desc);

-- order_items keep an immutable snapshot of title and unit price (D-37).
create table order_items (
  id                uuid primary key default gen_random_uuid(),
  order_id          uuid not null references orders(id) on delete cascade,
  org_id            uuid not null references organizations(id),
  book_id           uuid not null references books(id),
  title_snapshot    text not null,
  unit_price_tiyin  bigint not null check (unit_price_tiyin >= 0),
  quantity          int not null check (quantity between 1 and 100000),
  line_total_tiyin  bigint not null check (line_total_tiyin = unit_price_tiyin * quantity)
);
create index order_items_order_idx on order_items(order_id);

-- ---------- audit (D-15) — append-only for the runtime role ----------
create table audit_log (
  id             bigserial primary key,
  at             timestamptz not null default now(),
  actor_user_id  uuid,
  org_id         uuid,
  zone           text not null,
  action         text not null,
  entity         text not null,
  entity_id      text,
  details        jsonb not null default '{}'::jsonb
);
create index audit_org_idx on audit_log(org_id, at desc);

-- =====================================================================
-- Row-Level Security
-- =====================================================================
alter table users          enable row level security;  alter table users          force row level security;
alter table internal_roles enable row level security;  alter table internal_roles force row level security;
alter table organizations  enable row level security;  alter table organizations  force row level security;
alter table memberships    enable row level security;  alter table memberships    force row level security;
alter table books          enable row level security;  alter table books          force row level security;
alter table book_prices    enable row level security;  alter table book_prices    force row level security;
alter table orders         enable row level security;  alter table orders         force row level security;
alter table order_items    enable row level security;  alter table order_items    force row level security;
alter table audit_log      enable row level security;  alter table audit_log      force row level security;

-- users: login lookup (zone 'auth'), self, members of the same organisation, internal staff.
create policy users_select on users for select using (
  app_is_internal()
  or app_zone() = 'auth'
  or id = app_user_id()
  or exists (select 1 from memberships m where m.user_id = users.id and m.org_id = app_org_id())
);
create policy users_write on users for all using (app_is_internal()) with check (app_is_internal());

create policy internal_roles_select on internal_roles for select using (
  app_is_internal() or app_zone() = 'auth' or user_id = app_user_id()
);
create policy internal_roles_write on internal_roles for all using (app_is_internal()) with check (app_is_internal());

-- organizations: own org (active context or own membership) or internal.
create policy org_select on organizations for select using (
  app_is_internal()
  or id = app_org_id()
  or exists (select 1 from memberships m where m.org_id = organizations.id and m.user_id = app_user_id())
);
create policy org_write on organizations for all using (app_is_internal()) with check (app_is_internal());

create policy memberships_select on memberships for select using (
  app_is_internal() or org_id = app_org_id() or user_id = app_user_id()
);
create policy memberships_write on memberships for all using (app_is_internal()) with check (app_is_internal());

-- books: everyone with a context may read; only internal staff may change.
create policy books_select on books for select using (app_zone() in ('internal', 'workspace'));
create policy books_write on books for all using (app_is_internal()) with check (app_is_internal());
create policy book_prices_select on book_prices for select using (app_zone() in ('internal', 'workspace'));
create policy book_prices_insert on book_prices for insert with check (app_is_internal());

-- orders / order_items: strict tenant isolation; internal staff manage PRINTORA's own orders.
create policy orders_tenant on orders for all
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()))
  with check (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));
create policy order_items_tenant on order_items for all
  using (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()))
  with check (app_is_internal() or (app_zone() = 'workspace' and org_id = app_org_id()));

create policy audit_insert on audit_log for insert with check (
  app_is_internal() or app_zone() = 'auth' or org_id is null or org_id = app_org_id()
);
create policy audit_select on audit_log for select using (app_is_internal() or org_id = app_org_id());

-- =====================================================================
-- Grants for the runtime role
-- =====================================================================
grant usage on schema public to printora_app;
grant select, insert, update on users, internal_roles, organizations, memberships, books to printora_app;
grant delete on memberships to printora_app;
grant select, insert on book_prices to printora_app;
grant select, insert, update, delete on orders, order_items to printora_app;
grant select, insert, update, delete on otp_challenges, sessions to printora_app;
grant select, insert on audit_log to printora_app;
grant usage on all sequences in schema public to printora_app;
grant execute on function app_org_id(), app_user_id(), app_zone(), app_is_internal() to printora_app;
