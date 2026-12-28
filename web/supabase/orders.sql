-- ThandaPuck order requests from the website. Run once in the Supabase SQL editor. Safe to run again.
-- Names and addresses are private: only the website's server (service role) can read or write this table.
create table if not exists orders (
  id           uuid primary key,                  -- made by the order form, so a second tap cannot save the order twice
  created_at   timestamptz not null default now(),
  pucks        int  not null check (pucks between 1 and 10),
  name         text not null,
  phone        text not null,
  address      text not null,
  city         text not null,
  pin          text not null,
  ac           text not null default '',
  notified_at  timestamptz                        -- when Telegram accepted the message to the team; empty = not sent yet
);
create index if not exists orders_created on orders (created_at desc);

alter table orders enable row level security;
revoke all on orders from anon, authenticated;
grant select, insert, update, delete on orders to service_role;
