-- ============================================================
-- Departures (dated batches with seat availability)
-- Run in Supabase Dashboard > SQL Editor
-- ============================================================

create table if not exists departures (
  id             uuid primary key default gen_random_uuid(),
  trip_id        uuid not null references trips(id) on delete cascade,
  start_date     date not null,
  end_date       date,                      -- null = same day
  start_time     time,                      -- e.g. 20:45 (departure / reporting time)
  seats_total    int  not null default 20 check (seats_total >= 0),
  seats_booked   int  not null default 0  check (seats_booked >= 0),
  price_override numeric(10,2),             -- null = use trips.price
  status         text not null default 'open',  -- open | closed (sold-out is derived from seats)
  created_at     timestamptz default now()
);

create index if not exists departures_trip_idx  on departures (trip_id);
create index if not exists departures_start_idx on departures (start_date);

alter table departures enable row level security;
drop policy if exists "public read departures" on departures;
create policy "public read departures" on departures for select using (status = 'open');

-- Optional: seed upcoming Saturdays for every active trip (edit/remove as needed)
-- insert into departures (trip_id, start_date, end_date, start_time, seats_total)
-- select t.id, d::date, (d + (greatest(t.duration_days,1) - 1) * interval '1 day')::date, '20:45', 20
-- from trips t, generate_series(current_date, current_date + 60, interval '1 day') d
-- where t.is_active and extract(dow from d) = 6;

-- Link bookings to a departure (nullable: old enquiries have none)
alter table bookings add column if not exists departure_id uuid references departures(id) on delete set null;
