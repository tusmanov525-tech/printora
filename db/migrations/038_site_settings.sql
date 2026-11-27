-- 038_site_settings — PO 27.11.2026: contacts for the landing page («1. Telefon raqami: +998 95 165 000 05 2. Manzil:
-- Namangan sh., I.Karimov ko‘chasi 3. Ish vaqti: Du–Sha, 9:00–18:00 4. Instagram: Hozircha yo'q. Telegram:
-- https://t.me/printora») + «Landing page'ni owner sahifasidan boshqara oladi-a?» — the Owner edits them in the app.
--   * one row: contacts, the big title and text of the landing page, whether prices are shown;
--   * visitors read it through public_site() (only these fields); staff read it; the Owner (checked in the app) edits it.

create table site_settings (
  id           int primary key default 1 check (id = 1),
  phone        text check (phone is null or length(phone) <= 40),
  address      text check (address is null or length(address) <= 200),
  hours        text check (hours is null or length(hours) <= 100),
  telegram_url text check (telegram_url is null or telegram_url ~ '^https://t\.me/[A-Za-z0-9_+/-]{1,64}$'),
  instagram_url text check (instagram_url is null or instagram_url ~ '^https://(www\.)?instagram\.com/[A-Za-z0-9_.]{1,64}/?$'),
  hero_title   text check (hero_title is null or length(hero_title) between 5 and 120),
  hero_lead    text check (hero_lead is null or length(hero_lead) between 10 and 400),
  show_prices  boolean not null default true,
  updated_by   uuid,       -- who changed it (also in the audit log); no link to users, so the one row always stays
  updated_at   timestamptz not null default now()
);
insert into site_settings(id, phone, address, hours, telegram_url)
  values (1, '+998 95 165 000 05', 'Namangan sh., I.Karimov ko‘chasi', 'Du–Sha, 9:00–18:00', 'https://t.me/printora');

alter table site_settings enable row level security;
alter table site_settings force row level security;
create policy site_settings_select on site_settings for select using (app_is_internal() or current_user = 'printora_migrator');
create policy site_settings_update on site_settings for update using (app_is_internal()) with check (app_is_internal() and updated_by = app_user_id());
create policy site_settings_migrator on site_settings for all using (current_user = 'printora_migrator') with check (current_user = 'printora_migrator');
grant select on site_settings to printora_app;
grant update (phone, address, hours, telegram_url, instagram_url, hero_title, hero_lead, show_prices, updated_by, updated_at) on site_settings to printora_app;

create function public_site() returns table(phone text, address text, hours text, telegram_url text, instagram_url text, hero_title text, hero_lead text, show_prices boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select phone, address, hours, telegram_url, instagram_url, hero_title, hero_lead, show_prices from site_settings where id = 1
$$;
revoke all on function public_site() from public;
grant execute on function public_site() to printora_app;
