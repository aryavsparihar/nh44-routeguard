-- Terms of use (decision 29 Nov 2026, docs/decisions.md). A new account
-- agrees to the terms of use and the privacy notice before it can ask for a
-- role, and we keep which version it agreed to and when.
--
-- terms_version     the version of /terms the person agreed to (a date, like
--                   2026-11-29). The API sends the current one only after the
--                   person ticks the box (src/server/users/users.schemas.ts).
-- terms_accepted_at when, by the database's clock. A user token can't name
--                   this column, and the trigger below sets it.
--
-- Accounts made before the terms existed keep both null: we don't record an
-- agreement nobody gave.

alter table public.users
  add column terms_version     text,
  add column terms_accepted_at timestamptz,
  add constraint users_terms_version_format check (terms_version is null or terms_version ~ '^\d{4}-\d{2}-\d{2}$'),
  add constraint users_terms_together check ((terms_version is null) = (terms_accepted_at is null));

-- A user token may name the version, never the time.
grant insert (terms_version) on public.users to authenticated;

-- A self-signup must name a terms version. This sits in the insert policy,
-- not in the trigger, so the existing refusals (police, admin, someone
-- else's row) still answer 42501 first.
drop policy "Users create their own row with a self-service role" on public.users;
create policy "Users create their own row with a self-service role" on public.users
  for insert to authenticated
  with check (
    id = (select private.jwt_sub())
    and role in ('grower', 'trader', 'agent', 'driver')
    and terms_version is not null
  );

-- A row a user inserts for themselves (onboarding, as "authenticated") always
-- starts pending, and the time it agreed to the terms is the database's.
-- Same function as in 20261126040000_tcu_approval.sql, with the terms line
-- added.
create or replace function private.users_signup_pending()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    new.terms_accepted_at := case when new.terms_version is null then null else now() end;
    new.approval    := 'pending';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
  end if;
  return new;
end;
$$;
