-- Order tracking, problem reports and team reviews. Run once in the Supabase SQL editor, after orders.sql and reviews.sql.
-- Safe to run again. Nothing is deleted.
alter table orders add column if not exists status text not null default 'received'
  check (status in ('received', 'confirmed', 'packed', 'sent', 'delivered', 'cancelled'));
alter table orders add column if not exists status_times jsonb not null default '{}'::jsonb;   -- when each step was reached

create table if not exists order_problems (
  id           uuid primary key,                  -- made by the form, so a second tap cannot save it twice
  created_at   timestamptz not null default now(),
  phone        text not null,
  order_number text not null default '',
  text         text not null
);
create index if not exists order_problems_created on order_problems (created_at desc);
alter table order_problems enable row level security;
revoke all on order_problems from anon, authenticated;
grant select, insert, update, delete on order_problems to service_role;

-- a review by somebody of our own team says so
alter table reviews drop constraint if exists reviews_seen_check;
alter table reviews add constraint reviews_seen_check check (seen in ('prototype', 'app', 'website', 'team'));
