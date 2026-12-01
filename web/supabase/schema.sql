-- ThandaGrid database (Supabase Postgres). Run once in the Supabase SQL editor.
-- The browser reads with the anon key (select only). Writes happen only in API routes with the service role key.

create table if not exists telemetry (
  id         bigserial primary key,
  device_id  text        not null,
  ts         timestamptz not null,
  room_c     real        not null,   -- real sensor reading, never edited
  room_rh    real        not null,
  ac_on      boolean     not null,
  set_c      smallint    not null,
  fan        smallint    not null,
  mode       text        not null,
  ir_sent    boolean     not null default false,
  slot       smallint,
  fw         text,
  sensor     text,
  demo       boolean,
  minute     smallint,
  created_at timestamptz not null default now()
);
create index if not exists telemetry_device_ts on telemetry (device_id, ts desc);

create table if not exists events (
  id         bigserial primary key,
  device_id  text        not null,
  ts         timestamptz not null,
  type       text        not null,
  detail     text,
  created_at timestamptz not null default now()
);
create index if not exists events_device_ts on events (device_id, ts desc);

-- Android push tokens (Firebase Cloud Messaging). Never readable from the browser.
create table if not exists push_tokens (
  token      text primary key,
  role       text not null check (role in ('family', 'discom')),
  feeder     text,
  kind       text not null default 'fcm' check (kind in ('fcm', 'expo')),  -- expo: family app, fcm: DISCOM app
  updated_at timestamptz not null default now()
);
alter table push_tokens add column if not exists kind text not null default 'fcm';

-- Table privileges. New Supabase projects do not grant these automatically to tables made in SQL,
-- so without them every request fails with "permission denied for table" (42501), even with valid keys.
-- Row level security below still decides which rows each role may see.
grant usage on schema public to anon, authenticated, service_role;
grant select on telemetry, events to anon, authenticated;
grant select, insert, update, delete on telemetry, events, push_tokens to service_role;
grant usage, select on all sequences in schema public to service_role;

alter table telemetry   enable row level security;
alter table events      enable row level security;
alter table push_tokens enable row level security;

drop policy if exists "public read telemetry" on telemetry;
create policy "public read telemetry" on telemetry for select to anon using (true);
drop policy if exists "public read events" on events;
create policy "public read events" on events for select to anon using (true);
-- no anon policies on push_tokens: only the service role can read or write it
