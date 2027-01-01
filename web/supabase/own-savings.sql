-- Each home's own saving, its AC's details, and the model shared by all homes ("the boss").
-- Run once in the Supabase SQL editor. Safe to run again. Nothing is deleted.

-- What each room's AC did, hour by hour. Only hours with the AC on.
-- on_i / on_f: minutes at 24 C that use the same energy (inverter / non-inverter); save_i / save_f: the same, saved against the usual setting.
create table if not exists ac_hours (
  device_id text not null,
  room      smallint not null default 0,
  hour      timestamptz not null,
  minutes   real not null default 0,
  on_i real not null default 0, on_f real not null default 0,
  save_i real not null default 0, save_f real not null default 0,
  primary key (device_id, room, hour)
);

-- One more minute. In one step, so two readings at once never lose one.
create or replace function ac_minute(p_device text, p_room smallint, p_hour timestamptz, p_on_i real, p_on_f real, p_save_i real, p_save_f real)
returns void language sql set search_path = public as $$
  insert into ac_hours as h (device_id, room, hour, minutes, on_i, on_f, save_i, save_f)
  values (p_device, p_room, p_hour, 1, p_on_i, p_on_f, p_save_i, p_save_f)
  on conflict (device_id, room, hour) do update set minutes = least(60, h.minutes + 1),
    on_i = h.on_i + excluded.on_i, on_f = h.on_f + excluded.on_f, save_i = h.save_i + excluded.save_i, save_f = h.save_f + excluded.save_f
  where h.minutes < 60;
$$;

-- What a family told about the room's AC. They may skip it.
create table if not exists ac_info (
  device_id text not null,
  room      smallint not null default 0,
  brand     text,
  kind      text check (kind in ('inverter', 'fixed')),
  age       smallint,
  updated_at timestamptz not null default now(),
  primary key (device_id, room)
);

-- What each home's puck has learned, as 13 numbers, for the shared model. No times, no temperatures of the room.
create table if not exists home_votes (
  device_id text not null,
  room      smallint not null default 0,
  usual     smallint not null,
  nights    smallint not null,
  v         smallint[] not null,
  cool_min  real,                       -- minutes this room needs for 1 C, measured by the puck
  updated_at timestamptz not null default now(),
  primary key (device_id, room)
);

-- What the shared model made of them: the newest row goes to every puck.
create table if not exists shared_start (
  version serial primary key,
  made_at timestamptz not null default now(),
  homes   integer not null,
  w       smallint[] not null,          -- empty while there is nothing to say yet
  gain    real not null default 0
);

-- How each type of AC is used. Hours and settings are counted; there is no power meter, so no units are claimed here.
create or replace view ac_types with (security_invoker = true) as
  select coalesce(i.brand, 'not told') as brand, coalesce(i.kind, 'not told') as kind, i.age,
         count(distinct (h.device_id, h.room)) as homes, round((sum(h.minutes) / 60)::numeric, 1) as hours_on,
         round((100 * sum(h.save_i) / nullif(sum(h.save_i) + sum(h.on_i), 0))::numeric, 1) as saved_percent_inverter,
         round((100 * sum(h.save_f) / nullif(sum(h.save_f) + sum(h.on_f), 0))::numeric, 1) as saved_percent_non_inverter,
         round(avg(v.cool_min)::numeric, 1) as minutes_for_1c
  from ac_hours h left join ac_info i using (device_id, room) left join home_votes v using (device_id, room)
  group by 1, 2, 3;

alter table ac_hours enable row level security;
alter table ac_info enable row level security;
alter table home_votes enable row level security;
alter table shared_start enable row level security;
-- Only the website's server may read or write them.
revoke all on ac_hours, ac_info, home_votes, shared_start, ac_types from anon, authenticated;
revoke all on function ac_minute(text, smallint, timestamptz, real, real, real, real) from public, anon, authenticated;
grant select, insert, update, delete on ac_hours, ac_info, home_votes, shared_start to service_role;
grant select on ac_types to service_role;
grant usage, select on sequence shared_start_version_seq to service_role;
grant execute on function ac_minute(text, smallint, timestamptz, real, real, real, real) to service_role;
