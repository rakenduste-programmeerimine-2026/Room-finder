-- Remove the DEMO sample rooms from the hosted project; keep five default event
-- types (#124).
--
-- supabase/seed.sql was pushed to the hosted project ("until the real room
-- catalogue is filled"); the ASIO sync (#54) fills it now, so the samples only
-- clutter the room options. #124 Decisions: "delete by migration".
-- Locally, seed.sql runs after the migrations and adds them again for
-- development. Saved groups and searches that name one keep the code.
--
-- The DEMO rooms carried every event-type suggestion production had. #124
-- Decisions: "Keep the 5 types (Recommended)" and "A list of default types
-- (Recommended)": a list in the one-row room_sync_state, read like the rooms'
-- event types ("seeded": no approval needed, never queued, #87 unchanged).
-- Idempotent: running it again changes nothing.

delete from public.rooms
where code like 'DEMO-%'
  and asio_id is null;

alter table public.room_sync_state
  add column if not exists default_event_types text[] not null default '{}';

alter table public.room_sync_state
  drop constraint if exists room_sync_state_default_event_types_valid,
  add constraint room_sync_state_default_event_types_valid
    check (public.is_valid_label_array(default_event_types, 60, 20));

comment on column public.room_sync_state.default_event_types is
  'Event types every user is offered, like the rooms'' event types: no approval needed (#124).';

update public.room_sync_state
set default_event_types = '{kaitsmine,koosolek,loeng,seminar,töötuba}'
where id;

-- As in 20261202140100_add_event_type_review.sql, except that the default
-- types count as seeded.
create or replace function public.event_type_popularity()
returns table (event_type text, use_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with used as (
    select lower(s.event_type)                          as key,
           mode() within group (order by s.event_type)  as event_type,
           count(*)                                     as use_count,
           bool_or(s.owner_id = (select auth.uid()))    as used_by_caller
    from public.searches s
    group by lower(s.event_type)
  ),
  seeded as (
    select distinct on (lower(t.event_type))
           lower(t.event_type) as key,
           t.event_type
    from (
      select unnest(r.event_types) from public.rooms r
      union all
      select unnest(st.default_event_types) from public.room_sync_state st
    ) as t (event_type)
    order by lower(t.event_type), t.event_type
  ),
  approved as (
    select unnest(st.approved_event_types) as key
    from public.room_sync_state st
  )
  select coalesce(u.event_type, sd.event_type) as event_type,
         coalesce(u.use_count, 0)              as use_count
  from used u
  full join seeded sd on sd.key = u.key
  where sd.key is not null
     or u.key in (select a.key from approved a)
     or u.used_by_caller
  order by 2 desc, 1
$$;

comment on function public.event_type_popularity() is
  'Event types (seeded by rooms or the default list, approved by an admin, or used by the caller) with their use count over all users, most popular first. Aggregates only.';

-- As in 20261202140100_add_event_type_review.sql, except that a default type
-- is never queued.
create or replace function public.event_type_review_queue()
returns table (event_type text, user_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'event_type_review_queue: admins only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with used as (
    select lower(btrim(s.event_type))                         as key,
           mode() within group (order by btrim(s.event_type)) as event_type,
           count(distinct s.owner_id)                         as user_count
    from public.searches s
    group by lower(btrim(s.event_type))
  )
  select u.event_type, u.user_count
  from used u
  where u.user_count >= 2
    and not exists (
      select 1 from public.rooms r cross join unnest(r.event_types) as t (event_type)
      where lower(btrim(t.event_type)) = u.key
    )
    and not exists (
      select 1 from public.room_sync_state st cross join unnest(st.default_event_types) as t (event_type)
      where lower(btrim(t.event_type)) = u.key
    )
    and not exists (
      select 1 from public.room_sync_state st
      where u.key = any (st.approved_event_types) or u.key = any (st.rejected_event_types)
    )
  order by u.user_count desc, u.event_type;
end
$$;
