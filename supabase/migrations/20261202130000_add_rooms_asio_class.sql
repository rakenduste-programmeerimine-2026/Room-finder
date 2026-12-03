-- Each room's ASIO room class (#69; docs/data-model.md, 4.1).
--
-- ASIO's "Ressursi klass" (ARV, AUD10-20, ..., VÄLIS, ÜLD), written only by
-- the sync, so the backend can apply the class's rule (#68). Null: unknown,
-- e.g. seed DEMO- and hand-added rooms. Any class ASIO lists is accepted
-- (#74: "Any class ASIO lists"), so the check limits only the form.
--
-- apply_room_sync() is replaced to store it. The rest of #69 (room_class_rules,
-- the per-room overrides and the read-time view) is a later migration.
-- Rule: every UPDATE and DELETE in a function has a WHERE (docs/data-model.md).

alter table public.rooms
  add column asio_class text,
  -- Length is a working limit (Unconfirmed): ASIO's longest class today is 9 characters.
  add constraint rooms_asio_class_format
    check (asio_class is null or (char_length(asio_class) between 1 and 32 and asio_class = btrim(asio_class)));

comment on column public.rooms.asio_class is
  'ASIO room class ("Ressursi klass", #69), or null when unknown. Written by the sync.';

-- As in 20261202120000_fix_apply_room_sync_where.sql, plus asioClass per
-- upsert: a string or null is written; a missing key keeps the stored class
-- (null for a new row). The plan's optional complexity is not written: rule
-- changes apply at read time (#74 Decisions: "Immediately").
create or replace function public.apply_room_sync(p_plan jsonb, p_synced_at timestamptz)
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
                   or jsonb_typeof(u -> 'restricted') is distinct from 'boolean'
                   or coalesce(jsonb_typeof(u -> 'asioClass'), 'null') not in ('string', 'null')) then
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

  -- "asioClass": null writes null; an upsert without the key keeps the stored class.
  insert into public.rooms as r (code, asio_id, capacity, restricted, active, asio_class)
  select u ->> 'code', u ->> 'asioId', (u ->> 'capacity')::integer, (u ->> 'restricted')::boolean, true,
         u ->> 'asioClass'
  from jsonb_array_elements(p_plan -> 'upserts') u
  on conflict (code) do update
  set asio_id    = excluded.asio_id,
      capacity   = excluded.capacity,
      restricted = excluded.restricted,
      active     = true,
      asio_class = case
                     when (select u ? 'asioClass' from jsonb_array_elements(p_plan -> 'upserts') u
                           where u ->> 'code' = excluded.code)
                     then excluded.asio_class
                     else r.asio_class
                   end;

  update public.room_sync_state set last_synced_at = p_synced_at where id;
end
$$;

revoke execute on function public.apply_room_sync(jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.apply_room_sync(jsonb, timestamptz) to service_role;
