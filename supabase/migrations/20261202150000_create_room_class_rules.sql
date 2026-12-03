-- Room class rules, per-room overrides and the read-time view (#69, #68, #74;
-- docs/data-model.md, 4.1 and 4.9).
--
-- #74 Decisions: "Editable for all", "Immediately", "Override, but ASIO's *
-- stays", "Any class ASIO lists (Recommended)". Rule changes apply at once,
-- so effective values are computed when rooms are read (rooms_effective), as
-- effectiveRoom in src/lib/rooms/effective.ts defines, not written by the sync.
-- Rule: every UPDATE and DELETE in a function has a WHERE (docs/data-model.md).

-- room_class_rules -------------------------------------------------------------

create table public.room_class_rules (
  asio_class text primary key,
  -- Null: the class sets none; the room's hand-set rooms.complexity applies.
  complexity public.room_acquisition_complexity,
  restricted boolean not null default false,
  -- False: the class's places are not university rooms (VÄLIS) and read as inactive.
  synced     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- The same form as rooms.asio_class.
  constraint room_class_rules_asio_class_format
    check (char_length(asio_class) between 1 and 32 and asio_class = btrim(asio_class))
);

comment on table public.room_class_rules is
  'One rule per ASIO room class (#68, #69). Admins update them (#74); the sync adds new classes.';

create trigger room_class_rules_set_updated_at
  before update on public.room_class_rules
  for each row execute function public.set_updated_at();

-- #68's defaults, the same as DEFAULT_CLASS_RULES in src/lib/rooms/classes.ts.
-- Real rules, not sample data, so they live here; an existing row is kept.
insert into public.room_class_rules (asio_class, complexity, restricted, synced) values
  ('ARV',       'institute_permission', true,  true),
  ('NOU',       'contact_owner',        true,  true),
  ('RAK',       'contact_owner',        true,  true),
  ('SPE',       'contact_owner',        true,  true),
  ('ÜLD',       'contact_owner',        true,  true),
  ('VÄLIS',     null,                   true,  false),
  ('AUD10-20',  null,                   false, true),
  ('AUD21-25',  null,                   false, true),
  ('AUD26-30',  null,                   false, true),
  ('AUD31-40',  null,                   false, true),
  ('AUD41-50',  null,                   false, true),
  ('AUD51-70',  null,                   false, true),
  ('AUD71-100', null,                   false, true),
  ('AUDyle100', null,                   false, true)
on conflict (asio_class) do nothing;

alter table public.room_class_rules enable row level security;

revoke all on table public.room_class_rules from anon, authenticated;
grant select on table public.room_class_rules to authenticated;
-- Admins change a class's values; rows come only from this seed and the sync
-- ("Any class ASIO lists"), so no insert or delete for them.
grant update (complexity, restricted, synced) on table public.room_class_rules to authenticated;

create policy "room_class_rules: signed-in users can read"
  on public.room_class_rules for select to authenticated
  using (true);

create policy "room_class_rules: admins can update"
  on public.room_class_rules for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- rooms: ASIO's own "*" and the admins' overrides ----------------------------

alter table public.rooms
  add column asio_restricted     boolean,
  add column complexity_override public.room_acquisition_complexity,
  add column restricted_override boolean,
  add column capacity_override   integer,
  add constraint rooms_capacity_override_positive
    check (capacity_override is null or capacity_override > 0);

comment on column public.rooms.asio_restricted is
  'The room''s own "*" in ASIO (#69), or null when not yet known. Written by the sync.';
comment on column public.rooms.restricted is
  'ASIO''s "*" or the class''s, as the sync last wrote it. Read rooms_effective.restricted instead (#69).';
comment on column public.rooms.complexity_override is
  'An admin''s booking type for this room, or null: none (#69). Never written by the sync.';
comment on column public.rooms.restricted_override is
  'An admin''s restriction for this room, or null: none. Cannot lift ASIO''s own "*" (#69).';
comment on column public.rooms.capacity_override is
  'An admin''s capacity for this room, or null: none (#49). Never written by the sync.';

-- The effective values ------------------------------------------------------------
-- security_invoker: the reader's row level security on rooms and
-- room_class_rules applies. A room whose class has no rule (or no class) gets
-- ruleFor's UNRULED: complexity none, not restricted, synced.
-- own_restricted: ASIO's own "*"; where the sync has not stored it yet, the
-- stored rooms.restricted (hand-set for seed rows, ASIO's or the class's for
-- synced ones), so a room never reads as less restricted than before.

create view public.rooms_effective with (security_invoker = true) as
select
  r.code,
  r.asio_id,
  r.asio_class,
  coalesce(r.capacity_override, r.capacity)                         as capacity,
  coalesce(r.complexity_override, c.complexity, r.complexity)       as complexity,
  coalesce(r.asio_restricted, r.restricted)
    or coalesce(r.restricted_override, c.restricted, false)         as restricted,
  r.active and coalesce(c.synced, true)                             as active,
  r.bookable_for_teaching,
  r.aliases,
  r.event_types,
  -- What the values come from, for the admin panel (#73).
  r.capacity                                                        as asio_capacity,
  r.capacity_override,
  r.complexity                                                      as hand_complexity,
  r.complexity_override,
  coalesce(r.asio_restricted, r.restricted)                         as own_restricted,
  r.restricted_override,
  r.active                                                          as listed,
  r.created_at,
  r.updated_at
from public.rooms r
left join public.room_class_rules c on c.asio_class = r.asio_class;

comment on view public.rooms_effective is
  'Rooms with their effective capacity, complexity, restricted and active (#69), as effectiveRoom computes them.';

revoke all on table public.rooms_effective from anon, authenticated;
grant select on table public.rooms_effective to authenticated, service_role;

-- Admin writes ------------------------------------------------------------------
-- rooms stays read-only for clients; these functions check is_admin()
-- themselves and write only the override columns. False: no room has the code.

create function public.set_room_overrides(
  p_code text,
  p_complexity public.room_acquisition_complexity,
  p_restricted boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'set_room_overrides: admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.rooms
  set complexity_override = p_complexity,
      restricted_override = p_restricted
  where code = p_code;
  return found;
end
$$;

create function public.set_room_capacity(p_code text, p_capacity integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'set_room_capacity: admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.rooms
  set capacity_override = p_capacity
  where code = p_code;
  return found;
end
$$;

revoke execute on function public.set_room_overrides(text, public.room_acquisition_complexity, boolean)
  from public, anon;
grant execute on function public.set_room_overrides(text, public.room_acquisition_complexity, boolean)
  to authenticated;
revoke execute on function public.set_room_capacity(text, integer) from public, anon;
grant execute on function public.set_room_capacity(text, integer) to authenticated;

-- apply_room_sync ---------------------------------------------------------------
-- As in 20261202130000_add_rooms_asio_class.sql, plus:
-- - "asioRestricted" per upsert (optional boolean): the room's own "*". A
--   missing key keeps the stored value (null for a new row).
-- - every class an upsert names gets a rule row with the defaults (complexity
--   none, not restricted, synced) unless it has one (#74: "Any class ASIO lists").
-- It never writes the overrides or complexity.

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
                   or coalesce(jsonb_typeof(u -> 'asioClass'), 'null') not in ('string', 'null')
                   or (u ? 'asioRestricted' and jsonb_typeof(u -> 'asioRestricted') <> 'boolean')) then
    raise exception 'apply_room_sync: invalid plan item' using errcode = 'invalid_parameter_value';
  end if;

  if exists (select 1 from jsonb_array_elements(p_plan -> 'upserts') u
             group by u ->> 'code' having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_plan -> 'upserts') u
                group by u ->> 'asioId' having count(*) > 1) then
    raise exception 'apply_room_sync: a code or ASIO id appears twice in upserts'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.room_class_rules (asio_class)
  select distinct u ->> 'asioClass'
  from jsonb_array_elements(p_plan -> 'upserts') u
  where u ->> 'asioClass' is not null
  on conflict (asio_class) do nothing;

  update public.rooms r
  set asio_id = null
  where r.code in (select jsonb_array_elements_text(p_plan -> 'release'));

  update public.rooms r
  set active  = false,
      asio_id = case when (d ->> 'clearAsioId')::boolean then null else r.asio_id end
  from jsonb_array_elements(p_plan -> 'deactivate') d
  where r.code = d ->> 'code';

  -- "asioClass" / "asioRestricted": a value (or null) is written; an upsert
  -- without the key keeps the stored one.
  insert into public.rooms as r (code, asio_id, capacity, restricted, active, asio_class, asio_restricted)
  select u ->> 'code', u ->> 'asioId', (u ->> 'capacity')::integer, (u ->> 'restricted')::boolean, true,
         u ->> 'asioClass', (u ->> 'asioRestricted')::boolean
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
                   end,
      asio_restricted = case
                          when (select u ? 'asioRestricted' from jsonb_array_elements(p_plan -> 'upserts') u
                                where u ->> 'code' = excluded.code)
                          then excluded.asio_restricted
                          else r.asio_restricted
                        end;

  update public.room_sync_state set last_synced_at = p_synced_at where id;
end
$$;

revoke execute on function public.apply_room_sync(jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.apply_room_sync(jsonb, timestamptz) to service_role;
