-- FastPay Envíos E1 (design/envios/PLAN.md, decisions of 2026-12-23).
--
-- A driver is one person, known by their phone, who may work for several fleets (a store with its own motos,
-- or a courier company). Each fleet keeps its own delivery_drivers row (its pay rule, branches, history), now
-- tied to the person. The person:
--   - signs in with their phone and an SMS code (no fleet code, driver code or password);
--   - joins a fleet only by accepting its invitation;
--   - works with one fleet at a time and carries one delivery at a time across fleets;
--   - has one bank account for their earnings, whatever the fleet.
-- The code and password sign-in keeps working for drivers who have not moved yet (installed apps, phone sign-in
-- off): nothing here changes it.

-- 1. The person ---------------------------------------------------------------------------------------------

create table public.delivery_driver_people (
  id uuid primary key default gen_random_uuid(),
  -- Bolivian mobile, local form. Null for a driver created before E1 whose phone is not a valid mobile:
  -- that person cannot sign in by phone until a fleet invites them with a valid one.
  phone_normalized varchar(8),
  display_name varchar(120) not null,
  -- The fleet row the person works with now (chosen in «Elegir flota»). Null: none chosen yet.
  active_driver_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz,
  constraint delivery_driver_people_phone_check check (phone_normalized is null or phone_normalized ~ '^[67][0-9]{7}$'),
  constraint delivery_driver_people_name_check check (char_length(btrim(display_name)) between 2 and 120)
);
create unique index uq_delivery_driver_people_phone on public.delivery_driver_people (phone_normalized)
  where phone_normalized is not null;

alter table public.delivery_drivers add column person_id uuid references public.delivery_driver_people (id);
alter table public.delivery_driver_people
  add constraint delivery_driver_people_active_driver_fk
  foreign key (active_driver_id) references public.delivery_drivers (id) on delete set null;

-- Every existing driver gets a person of its own, without phone. The phone of those rows was typed by the
-- store and never proven, so rows are not joined because their phones match (fc-auth-seguridad §3): a driver
-- moves to the phone sign-in when a fleet invites them and they accept after proving their phone by SMS.
insert into public.delivery_driver_people (id, phone_normalized, display_name)
select d.id, null, d.display_name from public.delivery_drivers d;
update public.delivery_drivers set person_id = id;

-- A driver created the old way (store form, tests) gets a person of its own, without phone.
create or replace function public.delivery_drivers_person_v1() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.person_id is null then
    insert into public.delivery_driver_people (phone_normalized, display_name)
    values (null, new.display_name) returning id into new.person_id;
  end if;
  return new;
end $$;
revoke all on function public.delivery_drivers_person_v1() from public, anon, authenticated;
create trigger trg_delivery_drivers_person before insert on public.delivery_drivers
  for each row execute function public.delivery_drivers_person_v1();

alter table public.delivery_drivers alter column person_id set not null;
create unique index uq_delivery_drivers_person_fleet on public.delivery_drivers (tenant_id, person_id);
create index idx_delivery_drivers_person on public.delivery_drivers (person_id);

-- 2. Phone sign-in sessions of the person --------------------------------------------------------------------
-- The person's session only lists fleets and invitations and opens a fleet session (delivery_driver_credentials,
-- as before), which is what every delivery route checks.

create table public.delivery_driver_person_sessions (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.delivery_driver_people (id) on delete cascade,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint delivery_driver_person_sessions_hash_check check (token_hash ~ '^[0-9a-f]{64}$')
);
create index idx_delivery_driver_person_sessions_person on public.delivery_driver_person_sessions (person_id);

alter table public.fastpay_phone_codes drop constraint fastpay_phone_codes_purpose_check;
alter table public.fastpay_phone_codes add constraint fastpay_phone_codes_purpose_check
  check (purpose in ('LOGIN', 'VERIFY_PHONE', 'VERIFY_EMAIL', 'CHANGE_PHONE', 'DELETE_ACCOUNT', 'DRIVER_LOGIN'));

-- 3. Invitations ------------------------------------------------------------------------------------------------

create table public.delivery_driver_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  phone_normalized varchar(8) not null,
  first_name varchar(80) not null,
  last_name varchar(80) not null,
  pay_mode varchar(20) not null default 'NONE',
  pay_value numeric(12, 2) not null default 0,
  status varchar(10) not null default 'PENDING',
  invited_by_staff_user_id uuid,
  driver_id uuid references public.delivery_drivers (id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint delivery_driver_invitations_phone_check check (phone_normalized ~ '^[67][0-9]{7}$'),
  constraint delivery_driver_invitations_status_check check (status in ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED')),
  constraint delivery_driver_invitations_pay_check check (
    pay_mode in ('NONE', 'FIXED_PER_DELIVERY', 'PERCENT_OF_FEE', 'SALARY')
    and pay_value >= 0 and (pay_mode <> 'PERCENT_OF_FEE' or pay_value <= 100))
);
create unique index uq_delivery_driver_invitations_pending
  on public.delivery_driver_invitations (tenant_id, phone_normalized) where status = 'PENDING';
create index idx_delivery_driver_invitations_phone
  on public.delivery_driver_invitations (phone_normalized) where status = 'PENDING';

-- 4. One bank account per person ------------------------------------------------------------------------------

alter table public.driver_bank_accounts add column person_id uuid references public.delivery_driver_people (id) on delete cascade;
update public.driver_bank_accounts a set person_id = d.person_id from public.delivery_drivers d where d.id = a.driver_id;
create unique index uq_driver_bank_accounts_person on public.driver_bank_accounts (person_id) where person_id is not null;

-- 5. One delivery at a time across fleets ----------------------------------------------------------------------

-- True when the fleet row may take a delivery: the person carries none in another fleet and, if they chose a
-- fleet, it is this one.
create or replace function public.delivery_driver_free_v1(p_driver_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
      select 1
        from public.delivery_drivers me
        join public.delivery_drivers other on other.person_id = me.person_id and other.id <> me.id
        join public.delivery_assignments a on a.driver_id = other.id and a.status in ('ASSIGNED', 'ACCEPTED')
       where me.id = p_driver_id)
     and not exists (
      select 1
        from public.delivery_drivers me
        join public.delivery_driver_people p on p.id = me.person_id
        join public.delivery_drivers chosen on chosen.id = p.active_driver_id and chosen.status = 'ACTIVE'
       where me.id = p_driver_id and p.active_driver_id <> me.id);
$$;
revoke all on function public.delivery_driver_free_v1(uuid) from public, anon, authenticated;

-- The last word, for any path that assigns: the person's row is locked so two fleets cannot assign at once.
create or replace function public.delivery_assignments_one_at_a_time_v1() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('ASSIGNED', 'ACCEPTED')
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.driver_id <> new.driver_id) then
    perform 1 from public.delivery_driver_people p
      join public.delivery_drivers d on d.person_id = p.id
     where d.id = new.driver_id
       for update of p;
    if exists (
      select 1
        from public.delivery_drivers me
        join public.delivery_drivers other on other.person_id = me.person_id and other.id <> me.id
        join public.delivery_assignments a on a.driver_id = other.id and a.status in ('ASSIGNED', 'ACCEPTED')
       where me.id = new.driver_id) then
      raise exception 'DRIVER_BUSY_OTHER_FLEET' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.delivery_assignments_one_at_a_time_v1() from public, anon, authenticated;
create trigger trg_delivery_assignments_one_at_a_time before insert or update of status, driver_id
  on public.delivery_assignments for each row execute function public.delivery_assignments_one_at_a_time_v1();

-- Automatic dispatch picks only drivers who are free in every fleet. The function has one driver pick; the
-- patch is checked so a different definition fails the migration instead of being half applied.
do $$
declare
  v_def text;
  v_new text;
  v_marker constant text := 'and drv.status = ''ACTIVE''';
begin
  select pg_get_functiondef('public.flashdelivery_attempt_auto_dispatch_v1(uuid,uuid,uuid,uuid,bigint,text)'::regprocedure)
    into v_def;
  if (length(v_def) - length(replace(v_def, v_marker, ''))) / length(v_marker) <> 1 then
    raise exception 'auto dispatch: expected one driver pick';
  end if;
  v_new := replace(v_def, v_marker, v_marker || E'\n      and public.delivery_driver_free_v1(drv.id)');
  execute v_new;
end $$;

-- 6. Access ----------------------------------------------------------------------------------------------------

alter table public.delivery_driver_people enable row level security;
alter table public.delivery_driver_person_sessions enable row level security;
alter table public.delivery_driver_invitations enable row level security;
revoke all on public.delivery_driver_people, public.delivery_driver_person_sessions,
  public.delivery_driver_invitations from anon, authenticated;
