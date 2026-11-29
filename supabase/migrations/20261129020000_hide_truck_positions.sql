-- A truck's position goes only to the shipment's own agent and its driver.
--
-- The privacy notice and the terms say a driver's location is shared "only
-- with their own agent", and the TCU overview says "no truck positions". But
-- the read policy on public.shipments lets an admin read every row, and a
-- signed-in token could read last_location two ways the API can't filter:
--   - Supabase's Data API (/rest/v1/shipments?select=last_location);
--   - Realtime: a change event carries the row's readable columns to each
--     subscriber the read policy lets in, admins included.
--
-- Everyone signed in shares the database role "authenticated", so a column
-- grant can't tell an agent from TCU. Instead:
--   1. Nobody signed in may read last_location (every other column stays
--      readable). The Data API then refuses it, and Realtime leaves it out of
--      every event, since it checks has_column_privilege per column. The board
--      only uses events as a cue to reload.
--   2. private.my_truck_positions(ids) returns the positions of the shipments
--      in ids where the caller is the agent or the driver. It is in the
--      private schema, which the Data API doesn't expose, so only the app's
--      server calls it (src/server/shipments/shipments.repository.ts).
--
-- A new column on public.shipments now needs its own "grant select (col)" to
-- authenticated; supabase/tests/rls.test.sql fails until it has one.

revoke select on public.shipments from authenticated;
grant select (
  id, agent_id, driver_id, created_by, truck_number, truck_type, variety, tonnes,
  harvest_date, cold_stored, origin, destination, status, advice, eta,
  last_seen_at, is_demo, created_at, updated_at
) on public.shipments to authenticated;

create or replace function private.my_truck_positions(p_ids uuid[])
returns table (id uuid, lat double precision, lng double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         extensions.st_y(s.last_location::extensions.geometry),
         extensions.st_x(s.last_location::extensions.geometry)
  from public.shipments s
  where s.id = any (p_ids)
    and s.last_location is not null
    and (select private.jwt_sub()) is not null
    and (s.agent_id = (select private.jwt_sub()) or s.driver_id = (select private.jwt_sub()));
$$;

revoke all on function private.my_truck_positions(uuid[]) from public, anon, authenticated;
grant execute on function private.my_truck_positions(uuid[]) to authenticated;
