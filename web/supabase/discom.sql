-- DISCOM staff accounts, sign-ins and activity log. Run once in the Supabase SQL editor, after schema.sql.
-- These tables are separate from the family data. Only the website's server can reach them (service role key):
-- the browser keys have no rights on them at all.

create table if not exists discom_users (
  id           uuid primary key default gen_random_uuid(),
  login        text not null unique check (login = lower(login)),
  name         text not null,
  role         text not null check (role in ('admin', 'operator', 'viewer', 'master')),
  pass_hash    text not null,                    -- scrypt with its own salt, never the password
  must_change  boolean not null default false,   -- first sign-in with a temporary password
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists discom_sessions (
  token_hash  text primary key,                  -- SHA-256 of the cookie, so a copy of this table opens nothing
  user_id     uuid not null references discom_users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists discom_sessions_user on discom_sessions (user_id);

-- Who did what and when. Kept even if the account is removed.
create table if not exists discom_log (
  id       bigserial primary key,
  ts       timestamptz not null default now(),
  login    text not null,
  name     text not null default '',
  action   text not null,
  feeder   text,
  detail   text,
  ip_hash  text                                  -- keyed hash, only to slow down password guessing
);
create index if not exists discom_log_ts on discom_log (ts desc);
create index if not exists discom_log_ip on discom_log (ip_hash, ts desc);

alter table discom_users    enable row level security;
alter table discom_sessions enable row level security;
alter table discom_log      enable row level security;
revoke all on discom_users, discom_sessions, discom_log from anon, authenticated;
grant select, insert, update, delete on discom_users, discom_sessions to service_role;
revoke all on discom_log from service_role;
grant select, insert on discom_log to service_role;   -- the log can be added to, never changed
grant usage, select on sequence discom_log_id_seq to service_role;
