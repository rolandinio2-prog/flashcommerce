-- Access review fixes (2026-12-29).
--
-- 1. The first delivery tables had no RLS: the API connects as their owner, so nothing changes for it, but
--    `anon` and `authenticated` must not reach them.
-- 2. Wrong passwords are counted per account in the database (staff, drivers and platform operators).
-- 3. A driver who proved their phone may work for several fleets and has one bank account for all of them. No
--    fleet may hold a password that signs in as that person.

alter table public.deliveries enable row level security;
alter table public.delivery_drivers enable row level security;
alter table public.delivery_assignments enable row level security;
alter table public.delivery_driver_branches enable row level security;
alter table public.delivery_events enable row level security;
alter table public.delivery_zones enable row level security;
revoke all on public.deliveries, public.delivery_drivers, public.delivery_assignments,
  public.delivery_driver_branches, public.delivery_events, public.delivery_zones from anon, authenticated;

create table public.password_login_attempts (
  -- SHA-256 of the kind of account and what the person typed, whether or not that account exists.
  account_hash char(64) primary key,
  attempts integer not null default 1,
  -- End of the counting window, or of the lock once the limit is passed.
  expires_at timestamptz not null,
  constraint password_login_attempts_count_check check (attempts > 0)
);
create index password_login_attempts_expires_idx on public.password_login_attempts (expires_at);
alter table public.password_login_attempts enable row level security;
revoke all on public.password_login_attempts from anon, authenticated;

-- Sessions a fleet may have opened with a password it set for a driver who signs in by phone.
update public.delivery_driver_credentials c
   set status = 'REVOKED', revoked_at = coalesce(c.revoked_at, now()), updated_at = now()
  from public.delivery_drivers d
  join public.delivery_driver_people p on p.id = d.person_id
 where d.id = c.driver_id and c.status = 'ACTIVE' and p.phone_normalized is not null and d.password_hash is not null;
update public.delivery_drivers d
   set password_hash = null, password_change_required = false, updated_at = now()
  from public.delivery_driver_people p
 where p.id = d.person_id and p.phone_normalized is not null and d.password_hash is not null;
