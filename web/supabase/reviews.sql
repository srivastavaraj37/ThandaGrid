-- Reviews from the order page. Run once in the Supabase SQL editor. Safe to run again.
-- Only the website's server (service role) can read or write this table. A review is public only after the team allows it.
create table if not exists reviews (
  id          uuid primary key,                   -- made by the review form, so a second tap cannot save it twice
  created_at  timestamptz not null default now(),
  stars       int  not null check (stars between 1 and 5),
  name        text not null,
  text        text not null,
  seen        text not null check (seen in ('prototype', 'app', 'website')),
  status      text not null default 'new' check (status in ('new', 'shown', 'hidden'))
);
create index if not exists reviews_status on reviews (status, created_at desc);

alter table reviews enable row level security;
revoke all on reviews from anon, authenticated;
grant select, insert, update, delete on reviews to service_role;
