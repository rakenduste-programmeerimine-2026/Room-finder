-- Applies one room-list sync (#53, #54; docs/data-model.md, 4.5).
--
-- p_plan is the backend's RoomSyncPlan (src/lib/rooms/plan.ts, #54):
--   { "release":    ["<code>", ...],
--     "deactivate": [{ "code": "<code>", "clearAsioId": true|false }, ...],
--     "upserts":    [{ "code": "<code>", "asioId": "<id>",
--                     "capacity": <integer>|null, "restricted": true|false }, ...],
--     "counts": ... }                      -- other keys, such as counts, are ignored
--
-- In one transaction: releases (asio_id := null), then deactivations, then
-- upserts by code, then last_synced_at := p_synced_at. The order lets an ASIO
-- id move between rows without ever being held twice. Upserts write only
-- asio_id, capacity, restricted and active; aliases, complexity, event_types and
-- bookable_for_teaching are never touched (#53). Rows the plan does not name,
-- such as the seed DEMO- rooms, stay as they are (#54 plan.ts). Any error, e.g.
-- an id still held by another row, rolls the whole sync back.

create function public.apply_room_sync(p_plan jsonb, p_synced_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_synced_at is null
     or jsonb_typeof(p_plan) is distinct from 'object'
     or jsonb_typeof(p_plan -> 'release') is distinct from 'array'
     or jsonb_typeof(p_plan -> 'deactivate') is distinct from 'array'
     or jsonb_typeof(p_plan -> 'upserts') is distinct from 'array' then
    raise exception 'apply_room_sync: invalid plan or time' using errcode = 'invalid_parameter_value';
  end if;

  if exists (select 1 from jsonb_array_elements(p_plan -> 'release') e
             where jsonb_typeof(e) <> 'string')
     or exists (select 1 from jsonb_array_elements(p_plan -> 'deactivate') d
                where jsonb_typeof(d -> 'code') is distinct from 'string'
                   or jsonb_typeof(d -> 'clearAsioId') is distinct from 'boolean')
     or exists (select 1 from jsonb_array_elements(p_plan -> 'upserts') u
                where jsonb_typeof(u -> 'code') is distinct from 'string'
                   or jsonb_typeof(u -> 'asioId') is distinct from 'string'
                   or coalesce(jsonb_typeof(u -> 'capacity'), '') not in ('number', 'null')
                   or jsonb_typeof(u -> 'restricted') is distinct from 'boolean') then
    raise exception 'apply_room_sync: invalid plan item' using errcode = 'invalid_parameter_value';
  end if;

  if exists (select 1 from jsonb_array_elements(p_plan -> 'upserts') u
             group by u ->> 'code' having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_plan -> 'upserts') u
                group by u ->> 'asioId' having count(*) > 1) then
    raise exception 'apply_room_sync: a code or ASIO id appears twice in upserts'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.rooms r
  set asio_id = null
  where r.code in (select jsonb_array_elements_text(p_plan -> 'release'));

  update public.rooms r
  set active  = false,
      asio_id = case when (d ->> 'clearAsioId')::boolean then null else r.asio_id end
  from jsonb_array_elements(p_plan -> 'deactivate') d
  where r.code = d ->> 'code';

  insert into public.rooms (code, asio_id, capacity, restricted, active)
  select u ->> 'code', u ->> 'asioId', (u ->> 'capacity')::integer, (u ->> 'restricted')::boolean, true
  from jsonb_array_elements(p_plan -> 'upserts') u
  on conflict (code) do update
  set asio_id    = excluded.asio_id,
      capacity   = excluded.capacity,
      restricted = excluded.restricted,
      active     = true;

  update public.room_sync_state set last_synced_at = p_synced_at;
end
$$;

revoke execute on function public.apply_room_sync(jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.apply_room_sync(jsonb, timestamptz) to service_role;
