-- Fleet invites, hardened (3 Dec 2026).
--
--   1. Invite codes are stored as a SHA-256 hash, never as text. The agent
--      sees the code once, when it is made; afterwards the list shows only
--      its last 2 characters (code_hint). A code is single-use, lasts at
--      most 30 days and joining is rate limited (5 tries an hour), so the
--      8-character code is enough against guessing.
--   2. An agent can cancel an open code (revoked_at).
--   3. An agent can remove a driver from their fleet, and a driver can leave.
--      Either way an agent vouch goes (back to email; an Aadhaar check stays),
--      and the driver comes off that agent's open shipments, with the last
--      position cleared. Audited.
--   4. An agent can invite a driver by email instead of a code
--      (public.fleet_requests). The server looks the email up in Clerk; the
--      agent gets the same answer whether or not it belongs to a driver, and
--      a request to someone who isn't a driver, or who declined, shows as
--      "waiting" until it expires. So nobody can use it to find out who has
--      an account. The driver sees the request on /me and accepts or
--      declines. Only the functions below read the table.

-- ===========================================================================
-- 1 and 2: hashed codes, cancel
-- ===========================================================================
alter table public.agent_invites
  add column id uuid not null default gen_random_uuid(),
  add column code_hash text,
  add column code_hint text,
  add column revoked_at timestamptz;

update public.agent_invites
set code_hash = encode(sha256(convert_to(code, 'UTF8')), 'hex'),
    code_hint = right(code, 2);

alter table public.agent_invites drop constraint agent_invites_pkey;
alter table public.agent_invites drop column code;
alter table public.agent_invites add primary key (id);
alter table public.agent_invites
  alter column code_hash set not null,
  alter column code_hint set not null,
  add constraint agent_invites_code_hash_key unique (code_hash),
  add constraint agent_invites_code_hash_hex check (code_hash ~ '^[0-9a-f]{64}$'),
  add constraint agent_invites_code_hint check (code_hint ~ '^[A-HJ-NP-Z2-9]{2}$'),
  add constraint agent_invites_revoked_open check (revoked_at is null or accepted_by is null);

comment on column public.agent_invites.code_hash is 'SHA-256 of the 8-character code; the code itself is never stored.';
comment on column public.agent_invites.code_hint is 'The code''s last 2 characters, so the agent can tell codes apart.';

create or replace function private.invite_code_hash(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(upper(p_code), 'UTF8')), 'hex');
$$;

revoke all on function private.invite_code_hash(text) from public, anon, authenticated;

-- The new code comes back once, here, and is never stored. At most 20 open
-- codes, and 10 new ones an hour, per agent.
drop function private.create_agent_invite(integer);

create function private.create_agent_invite(p_days integer default 7)
returns table (id uuid, code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub      text := private.jwt_sub();
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes    bytea;
  v_code     text;
  v_id       uuid;
  v_expires  timestamptz;
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents create invites' using errcode = '42501';
  end if;
  if not exists (select 1 from public.users u where u.id = v_sub) then
    raise exception 'finish onboarding first' using errcode = '23503';
  end if;
  if p_days is null or p_days < 1 or p_days > 30 then
    raise exception 'p_days must be 1 to 30' using errcode = '22023';
  end if;

  if (select count(*) from public.agent_invites i
      where i.agent_id = v_sub and i.accepted_by is null and i.revoked_at is null and i.expires_at > now()) >= 20
     or (select count(*) from public.agent_invites i
         where i.agent_id = v_sub and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many open or new invites' using errcode = '54000';
  end if;

  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, 1 + (get_byte(v_bytes, i) % 32), 1);
    end loop;
    begin
      insert into public.agent_invites (code_hash, code_hint, agent_id, expires_at)
      values (private.invite_code_hash(v_code), right(v_code, 2), v_sub, now() + make_interval(days => p_days))
      returning agent_invites.id, agent_invites.expires_at into v_id, v_expires;
      exit;
    exception when unique_violation then
      -- a clash in a 32^8 space: try another code
    end;
  end loop;

  return query select v_id, v_code, v_expires;
end;
$$;

revoke all on function private.create_agent_invite(integer) from public, anon;
grant execute on function private.create_agent_invite(integer) to authenticated;

-- The agent cancels one of their own open codes. Same answer for "not
-- yours" and "no such code".
create or replace function private.revoke_agent_invite(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents cancel invites' using errcode = '42501';
  end if;
  update public.agent_invites i set revoked_at = now()
  where i.id = p_id and i.agent_id = v_sub and i.accepted_by is null and i.revoked_at is null;
  if not found then
    raise exception 'no open invite with this id' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function private.revoke_agent_invite(uuid) from public, anon;
grant execute on function private.revoke_agent_invite(uuid) to authenticated;

-- ===========================================================================
-- Joining and leaving, shared by codes and email requests
-- ===========================================================================

-- Puts a driver in an agent's fleet. Joining a different agent removes an
-- agent_vouched level (the new agent vouches again), as before. Audited.
create or replace function private.join_fleet(p_driver text, p_agent text, p_how text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  select u.agent_id into v_old from public.users u where u.id = p_driver for update;
  update public.users u
  set agent_id = p_agent,
      verification_level = case
        when v_old is distinct from p_agent and u.verification_level::text = 'agent_vouched'
        then 'email'::public.verification_level
        else u.verification_level end
  where u.id = p_driver;
  perform public.write_audit('driver.joined_agent', 'user', p_driver, null, null,
                             jsonb_build_object('agent_id', p_agent, 'previous_agent_id', v_old, 'how', p_how));
end;
$$;

revoke all on function private.join_fleet(text, text, text) from public, anon, authenticated;

-- Takes a driver out of an agent's fleet: the vouch goes (an Aadhaar check
-- stays), and they come off that agent's open shipments, last position
-- cleared. Audited by the caller.
create or replace function private.detach_driver(p_driver text, p_agent text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.users u
  set agent_id = null,
      verification_level = case when u.verification_level::text = 'agent_vouched'
                                then 'email'::public.verification_level else u.verification_level end
  where u.id = p_driver and u.agent_id = p_agent;

  update public.shipments s
  set driver_id = null, last_location = null, last_seen_at = null
  where s.driver_id = p_driver and s.agent_id = p_agent and s.status <> 'delivered';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function private.detach_driver(text, text) from public, anon, authenticated;

-- A driver joins with a code. Looked up by its hash; a cancelled code counts
-- as used.
create or replace function private.accept_agent_invite(p_code text)
returns table (agent_id text, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub    text := private.jwt_sub();
  v_invite public.agent_invites%rowtype;
begin
  if v_sub is null or private.jwt_role() is distinct from 'driver' then
    raise exception 'only drivers accept invites' using errcode = '42501';
  end if;

  select * into v_invite from public.agent_invites i
  where i.code_hash = private.invite_code_hash(p_code) for update;
  if not found then
    raise exception 'no such invite' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.users u where u.id = v_sub) then
    raise exception 'finish onboarding first' using errcode = '23503';
  end if;

  if v_invite.accepted_by = v_sub then
    return query select v_invite.agent_id, 'repeat'::text;
    return;
  end if;
  if v_invite.accepted_by is not null or v_invite.revoked_at is not null or v_invite.expires_at <= now() then
    raise exception 'invite used or expired' using errcode = '55000';
  end if;

  update public.agent_invites i set accepted_by = v_sub, accepted_at = now() where i.id = v_invite.id;
  perform private.join_fleet(v_sub, v_invite.agent_id, 'code');
  return query select v_invite.agent_id, 'joined'::text;
end;
$$;

-- The agent removes a driver from their fleet.
create or replace function private.remove_fleet_driver(p_driver text, p_request_id text default null)
returns table (shipments_unassigned integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
  v_n   integer;
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents remove drivers' using errcode = '42501';
  end if;
  perform 1 from public.users u where u.id = p_driver and u.role::text = 'driver' and u.agent_id = v_sub for update;
  if not found then
    raise exception 'not a driver in your fleet' using errcode = 'P0002';
  end if;
  v_n := private.detach_driver(p_driver, v_sub);
  perform public.write_audit('driver.removed_from_fleet', 'user', p_driver, null, p_request_id,
                             jsonb_build_object('agent_id', v_sub, 'shipments_unassigned', v_n));
  return query select v_n;
end;
$$;

revoke all on function private.remove_fleet_driver(text, text) from public, anon;
grant execute on function private.remove_fleet_driver(text, text) to authenticated;

-- A driver leaves their agent's fleet.
create or replace function private.leave_fleet(p_request_id text default null)
returns table (shipments_unassigned integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub   text := private.jwt_sub();
  v_agent text;
  v_n     integer;
begin
  if v_sub is null or private.jwt_role() is distinct from 'driver' then
    raise exception 'only drivers leave a fleet' using errcode = '42501';
  end if;
  select u.agent_id into v_agent from public.users u where u.id = v_sub for update;
  if v_agent is null then
    raise exception 'you are not in a fleet' using errcode = 'P0002';
  end if;
  v_n := private.detach_driver(v_sub, v_agent);
  perform public.write_audit('driver.left_fleet', 'user', v_sub, null, p_request_id,
                             jsonb_build_object('agent_id', v_agent, 'shipments_unassigned', v_n));
  return query select v_n;
end;
$$;

revoke all on function private.leave_fleet(text) from public, anon;
grant execute on function private.leave_fleet(text) to authenticated;

-- ===========================================================================
-- 4: invite by email
-- ===========================================================================
create table public.fleet_requests (
  id          uuid primary key default gen_random_uuid(),
  agent_id    text not null references public.users (id) on delete cascade,
  -- null when the email isn't an approved driver's: kept so the agent's list
  -- looks the same either way.
  driver_id   text references public.users (id) on delete cascade,
  email_hint  text not null check (char_length(email_hint) between 3 and 80),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  decided_at  timestamptz,
  constraint fleet_requests_expiry check (expires_at > created_at),
  constraint fleet_requests_decided check ((status = 'pending') = (decided_at is null))
);

create index fleet_requests_agent_idx on public.fleet_requests (agent_id, created_at desc);
create index fleet_requests_driver_idx on public.fleet_requests (driver_id) where status = 'pending';
-- One open request per agent and driver.
create unique index fleet_requests_one_open on public.fleet_requests (agent_id, driver_id)
  where status = 'pending' and driver_id is not null;

alter table public.fleet_requests enable row level security;
revoke all on public.fleet_requests from anon, authenticated;

comment on table public.fleet_requests is
  'An agent''s request for a driver to join their fleet, by email. Read only through private functions, so an agent can''t tell whether an email has an account.';

-- The agent sends a request. p_driver is the account the server found for
-- the email in Clerk, or null; the function keeps it only if that account is
-- an approved driver not already in this fleet. At most 20 waiting requests
-- and 20 new ones an hour per agent.
create or replace function private.request_driver(p_driver text, p_email_hint text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub    text := private.jwt_sub();
  v_driver text;
  v_id     uuid;
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents invite drivers' using errcode = '42501';
  end if;
  if (select count(*) from public.fleet_requests r
      where r.agent_id = v_sub and r.status = 'pending' and r.expires_at > now()) >= 20
     or (select count(*) from public.fleet_requests r
         where r.agent_id = v_sub and r.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many requests' using errcode = '54000';
  end if;

  select u.id into v_driver from public.users u
  where u.id = p_driver and u.role::text = 'driver' and u.approval = 'approved'
    and u.agent_id is distinct from v_sub;

  if v_driver is not null then
    select r.id into v_id from public.fleet_requests r
    where r.agent_id = v_sub and r.driver_id = v_driver and r.status = 'pending' and r.expires_at > now();
    if found then
      return v_id;
    end if;
    -- An old waiting one past its expiry would block the unique index.
    update public.fleet_requests r set status = 'cancelled', decided_at = now()
    where r.agent_id = v_sub and r.driver_id = v_driver and r.status = 'pending';
  end if;

  insert into public.fleet_requests (agent_id, driver_id, email_hint)
  values (v_sub, v_driver, p_email_hint)
  returning fleet_requests.id into v_id;
  return v_id;
end;
$$;

revoke all on function private.request_driver(text, text) from public, anon;
grant execute on function private.request_driver(text, text) to authenticated;

-- The agent's requests, newest first. "waiting" covers pending, declined and
-- not-a-driver alike until the request expires.
create or replace function private.my_fleet_requests_sent()
returns table (id uuid, email_hint text, status text, created_at timestamptz, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents list their requests' using errcode = '42501';
  end if;
  return query
    select r.id, r.email_hint,
           case
             when r.status = 'accepted' then 'joined'
             when r.status = 'cancelled' then 'cancelled'
             when r.expires_at <= now() then 'expired'
             else 'waiting'
           end,
           r.created_at, r.expires_at
    from public.fleet_requests r
    where r.agent_id = v_sub
    order by r.created_at desc
    limit 50;
end;
$$;

revoke all on function private.my_fleet_requests_sent() from public, anon;
grant execute on function private.my_fleet_requests_sent() to authenticated;

-- The agent cancels a waiting request.
create or replace function private.cancel_fleet_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
begin
  if v_sub is null or private.jwt_role() is distinct from 'agent' then
    raise exception 'only agents cancel requests' using errcode = '42501';
  end if;
  -- A declined request still looks "waiting" to the agent, so it can be
  -- cancelled too.
  update public.fleet_requests r set status = 'cancelled', decided_at = coalesce(r.decided_at, now())
  where r.id = p_id and r.agent_id = v_sub and r.status in ('pending', 'declined') and r.expires_at > now();
  if not found then
    raise exception 'no waiting request with this id' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function private.cancel_fleet_request(uuid) from public, anon;
grant execute on function private.cancel_fleet_request(uuid) to authenticated;

-- The driver's waiting requests, with each agent's name.
create or replace function private.my_fleet_requests()
returns table (id uuid, agent_id text, agent_name text, created_at timestamptz, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
begin
  if v_sub is null or private.jwt_role() is distinct from 'driver' then
    raise exception 'only drivers list requests to them' using errcode = '42501';
  end if;
  return query
    select r.id, r.agent_id, a.display_name, r.created_at, r.expires_at
    from public.fleet_requests r
    join public.users a on a.id = r.agent_id
    where r.driver_id = v_sub and r.status = 'pending' and r.expires_at > now()
    order by r.created_at desc;
end;
$$;

revoke all on function private.my_fleet_requests() from public, anon;
grant execute on function private.my_fleet_requests() to authenticated;

-- The driver accepts or declines. The row is locked, so two answers at once
-- can't both win.
create or replace function private.answer_fleet_request(p_id uuid, p_accept boolean)
returns table (agent_id text, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub text := private.jwt_sub();
  v_req public.fleet_requests%rowtype;
begin
  if v_sub is null or private.jwt_role() is distinct from 'driver' then
    raise exception 'only drivers answer requests' using errcode = '42501';
  end if;
  if p_accept is null then
    raise exception 'accept or decline' using errcode = '22023';
  end if;
  select * into v_req from public.fleet_requests r where r.id = p_id and r.driver_id = v_sub for update;
  if not found then
    raise exception 'no such request' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' or v_req.expires_at <= now() then
    raise exception 'request already answered, cancelled or expired' using errcode = '55000';
  end if;

  update public.fleet_requests r
  set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
  where r.id = p_id;
  if p_accept then
    perform private.join_fleet(v_sub, v_req.agent_id, 'email');
    return query select v_req.agent_id, 'joined'::text;
  else
    return query select v_req.agent_id, 'declined'::text;
  end if;
end;
$$;

revoke all on function private.answer_fleet_request(uuid, boolean) from public, anon;
grant execute on function private.answer_fleet_request(uuid, boolean) to authenticated;
