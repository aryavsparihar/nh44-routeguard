-- Aadhaar check: one card, one account; a new name needs a new check.
--
-- Two holes found on 3 Dec 2026:
--   1. The check compares the name on the card with the profile name, and the
--      name could be changed at any time afterwards (or set to someone else's
--      name first). Changing the name now removes "Aadhaar checked".
--   2. Nothing stopped one card from checking many accounts. The server now
--      sends a keyed fingerprint of the card (HMAC-SHA256 of the card's name,
--      date of birth, gender and last 4 digits, under a server secret), and
--      a card is held by one account at a time. We never see or keep the
--      details themselves: only the 64-character fingerprint.
--
-- TCU can release a held card (public.tcu_release_aadhaar) when a person says
-- their card is used on another account; the refused attempt writes an audit
-- row that names the account holding it.

-- ---------------------------------------------------------------------------
-- aadhaar_holds: which account a card is held by. No policies: only the
-- security definer functions below read or write it.
-- ---------------------------------------------------------------------------
create table public.aadhaar_holds (
  fingerprint text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  user_id     text not null references public.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create index aadhaar_holds_user_id_idx on public.aadhaar_holds (user_id);

alter table public.aadhaar_holds enable row level security;
revoke all on public.aadhaar_holds from anon, authenticated;

comment on table public.aadhaar_holds is
  'One Aadhaar card, one account: a keyed fingerprint of the card (never its details) and the account holding it.';

-- ---------------------------------------------------------------------------
-- The level a user falls back to when they lose "Aadhaar checked": vouched
-- if their current agent vouched for them, otherwise email.
-- ---------------------------------------------------------------------------
create or replace function private.level_without_aadhaar(p_user_id text, p_agent_id text)
returns public.verification_level
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_agent_id is not null and exists (
      select 1 from public.verifications v
      where v.user_id = p_user_id and v.method = 'agent_vouch' and v.verdict = 'verified'
        and v.verified_by = p_agent_id
    ) then 'agent_vouched'::public.verification_level
    else 'email'::public.verification_level
  end;
$$;

revoke all on function private.level_without_aadhaar(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A new name removes "Aadhaar checked". The card stays held by this account,
-- so the person can scan again with their new name.
-- ---------------------------------------------------------------------------
create or replace function private.drop_aadhaar_on_rename()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.verification_level = 'aadhaar_qr' and new.display_name is distinct from old.display_name then
    new.verification_level := private.level_without_aadhaar(new.id, new.agent_id);
    -- Seed and admin scripts run without a signed-in caller; write_audit
    -- needs one.
    if private.jwt_sub() is not null then
      perform public.write_audit('verification.aadhaar_dropped', 'user', new.id, 'name changed', null,
                                 jsonb_build_object('verification_level', new.verification_level));
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.drop_aadhaar_on_rename() from public, anon, authenticated;

create trigger users_drop_aadhaar_on_rename
  before update of display_name on public.users
  for each row execute function private.drop_aadhaar_on_rename();

-- ---------------------------------------------------------------------------
-- record_aadhaar_check now takes the card's fingerprint and answers with an
-- outcome: 'recorded', or 'card_in_use' when another account holds the card
-- (then nothing about the level changes). Same checks as before
-- (20261126040000_tcu_approval.sql) otherwise.
-- ---------------------------------------------------------------------------
drop function private.record_aadhaar_check(text, text, text, text, text);

create function private.record_aadhaar_check(
  p_verdict         text,
  p_last4           text,
  p_consent_version text,
  p_cert_version    text,
  p_request_id      text default null,
  p_fingerprint     text default null
)
returns table (verification_level text, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub    text := private.jwt_sub();
  v_user   public.users%rowtype;
  v_holder text;
begin
  if v_sub is null or coalesce(private.jwt_role(), '') not in ('driver', 'agent') then
    raise exception 'only drivers and agents use the Aadhaar check' using errcode = '42501';
  end if;
  if p_verdict not in ('verified', 'manual_review', 'rejected') then
    raise exception 'bad verdict' using errcode = '22023';
  end if;
  if p_last4 is not null and p_last4 !~ '^[0-9]{4}$' then
    raise exception 'bad last4' using errcode = '22023';
  end if;
  if p_consent_version is null or length(p_consent_version) > 40 then
    raise exception 'consent version needed' using errcode = '22023';
  end if;
  if p_verdict <> 'rejected' and (p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$') then
    raise exception 'card fingerprint needed' using errcode = '22023';
  end if;

  select * into v_user from public.users u where u.id = v_sub for update;
  if not found then
    raise exception 'finish setting up your account first' using errcode = 'P0002';
  end if;

  if p_verdict <> 'rejected' then
    if p_verdict = 'verified' then
      -- Claim the card. Two accounts racing for one card: the second waits
      -- on the primary key, then sees the first one's row below.
      insert into public.aadhaar_holds (fingerprint, user_id) values (p_fingerprint, v_sub)
      on conflict (fingerprint) do nothing;
    end if;
    select h.user_id into v_holder from public.aadhaar_holds h where h.fingerprint = p_fingerprint;

    if v_holder is not null and v_holder <> v_sub then
      insert into public.verifications (user_id, method, verdict, consent_version, cert_version)
      values (v_sub, 'aadhaar_qr', 'rejected', p_consent_version, p_cert_version);
      perform public.write_audit('verification.aadhaar_qr', 'user', v_sub, null, p_request_id,
                                 jsonb_build_object('verdict', 'rejected', 'reason', 'card_in_use',
                                                    'cert_version', p_cert_version));
      -- So TCU can see which account holds the card (target = the holder).
      perform public.write_audit('verification.aadhaar_card_in_use', 'user', v_holder, null, p_request_id, null);
      return query select v_user.verification_level::text, 'card_in_use'::text;
      return;
    end if;

    -- One card per account: a new card replaces the one held before.
    if p_verdict = 'verified' then
      delete from public.aadhaar_holds h where h.user_id = v_sub and h.fingerprint <> p_fingerprint;
    end if;
  end if;

  insert into public.verifications (user_id, method, verdict, last4, consent_version, cert_version)
  values (v_sub, 'aadhaar_qr', p_verdict::public.verification_verdict,
          case when p_verdict = 'rejected' then null else p_last4 end,
          p_consent_version, p_cert_version);

  -- Only a clean match raises the level; official accounts keep theirs.
  if p_verdict = 'verified' and v_user.verification_level::text <> 'official' then
    update public.users u set verification_level = 'aadhaar_qr' where u.id = v_sub;
    v_user.verification_level := 'aadhaar_qr';
  end if;

  perform public.write_audit('verification.aadhaar_qr', 'user', v_sub, null, p_request_id,
                             jsonb_build_object('verdict', p_verdict, 'cert_version', p_cert_version));
  return query select v_user.verification_level::text, 'recorded'::text;
end;
$$;

revoke all on function private.record_aadhaar_check(text, text, text, text, text, text) from public, anon;
grant execute on function private.record_aadhaar_check(text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- TCU releases the card(s) an account holds, with a written reason. If the
-- account was "Aadhaar checked", it falls back to vouched or email.
-- ---------------------------------------------------------------------------
create or replace function public.tcu_release_aadhaar(p_user text, p_reason text, p_request_id text default null)
returns table (released integer, verification_level text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.users%rowtype;
  v_n    integer;
begin
  if private.jwt_role() is distinct from 'admin' then
    raise exception 'only TCU can release an Aadhaar card' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 5 or length(p_reason) > 500 then
    raise exception 'a reason of 5 to 500 characters is needed' using errcode = '22023';
  end if;

  select * into v_user from public.users u where u.id = p_user for update;
  if not found then
    raise exception 'no such user' using errcode = 'P0002';
  end if;

  delete from public.aadhaar_holds h where h.user_id = p_user;
  get diagnostics v_n = row_count;

  if v_user.verification_level = 'aadhaar_qr' then
    v_user.verification_level := private.level_without_aadhaar(v_user.id, v_user.agent_id);
    update public.users u set verification_level = v_user.verification_level where u.id = p_user;
  end if;

  perform public.write_audit('verification.aadhaar_released', 'user', p_user, btrim(p_reason), p_request_id,
                             jsonb_build_object('released', v_n));
  return query select v_n, v_user.verification_level::text;
end;
$$;

revoke all on function public.tcu_release_aadhaar(text, text, text) from public, anon;
grant execute on function public.tcu_release_aadhaar(text, text, text) to authenticated;
