-- One row per requestId. No names, emails, keys or chat text. "caller" is a keyed hash of the network address, for the hourly limit.
create table if not exists bookings (
  partner text not null,
  request_id uuid not null,
  sandbox uuid,
  item text,
  date text,
  price numeric,
  people integer,
  state text not null check (state in ('held', 'booked', 'refused', 'released', 'expired')),
  expires_at bigint,
  reference text,
  reason text,
  created_at bigint not null,
  caller text,
  primary key (partner, request_id)
);
-- The database, not the code, keeps a slot from being held twice.
create unique index if not exists one_active_slot on bookings (partner, sandbox, item, date) where state in ('held', 'booked');
alter table bookings add column if not exists caller text;
create index if not exists by_age on bookings (partner, created_at);
-- Plans between their first confirm and their last answer, for the sweep. "legs" holds each site's name and requestId, nothing else.
create table if not exists plans (
  id uuid primary key,
  legs jsonb not null,
  created_at bigint not null,
  caller text
);
