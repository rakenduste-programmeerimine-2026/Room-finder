-- Admin approval before a new event type is shared (#87; docs/data-model.md,
-- 4.4 and 4.9).
--
-- "Both: 2 users, then admin": a type used by at least 2 different owners
-- waits in the admins' queue; it reaches everyone's suggestions only once an
-- admin approves it. Seeded types (rooms.event_types) need no approval.
--
-- Decisions are kept as keys, lower(btrim(event_type)), in two columns of the
-- existing one-row room_sync_state table instead of a new table (the database
-- & quality role's choice). Clients cannot read them: only the functions
-- below, which check is_admin() themselves (#72), and event_type_popularity().
-- Rule: every UPDATE and DELETE in a function has a WHERE (docs/data-model.md).

alter table public.room_sync_state
  add column approved_event_types text[] not null default '{}',
  add column rejected_event_types text[] not null default '{}';

comment on column public.room_sync_state.approved_event_types is
  'Event types an admin approved (#87), as lower(btrim(event_type)): shared with everyone.';
comment on column public.room_sync_state.rejected_event_types is
  'Event types an admin rejected (#87), as lower(btrim(event_type)): never shared, never queued again.';

-- As in 20261125190300_create_event_type_popularity.sql, except that a type
-- used by 2+ owners is listed only when an admin approved it.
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
    from public.rooms r
    cross join unnest(r.event_types) as t (event_type)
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
  'Event types (seeded, approved by an admin, or used by the caller) with their use count over all users, most popular first. Aggregates only.';

-- The queue: types used by 2+ owners, not seeded and not yet decided, with the
-- most used spelling and the number of owners. Aggregates only.
create function public.event_type_review_queue()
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
      select 1 from public.room_sync_state st
      where u.key = any (st.approved_event_types) or u.key = any (st.rejected_event_types)
    )
  order by u.user_count desc, u.event_type;
end
$$;

-- Approves or rejects a queued type, matched case-insensitively. False when
-- the type is not in the queue (unknown, fewer than 2 owners, seeded or
-- already decided).
create function public.decide_event_type(p_event_type text, p_decision text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := lower(btrim(p_event_type));
begin
  if not public.is_admin() then
    raise exception 'decide_event_type: admins only' using errcode = 'insufficient_privilege';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'decide_event_type: decision must be approved or rejected'
      using errcode = 'invalid_parameter_value';
  end if;

  if not exists (select 1 from public.event_type_review_queue() q where lower(q.event_type) = v_key) then
    return false;
  end if;

  if p_decision = 'approved' then
    update public.room_sync_state
    set approved_event_types = array_append(approved_event_types, v_key)
    where id;
  else
    update public.room_sync_state
    set rejected_event_types = array_append(rejected_event_types, v_key)
    where id;
  end if;
  return true;
end
$$;

-- Takes an admin's decision back: the type returns to the queue (if still used
-- by 2+ owners) and is no longer shared. False when it was not decided.
create function public.undo_event_type_decision(p_event_type text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := lower(btrim(p_event_type));
begin
  if not public.is_admin() then
    raise exception 'undo_event_type_decision: admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.room_sync_state
  set approved_event_types = array_remove(approved_event_types, v_key),
      rejected_event_types = array_remove(rejected_event_types, v_key)
  where id
    and (v_key = any (approved_event_types) or v_key = any (rejected_event_types));
  return found;
end
$$;

-- The decided types, for an admin to take a decision back. Keys only.
create function public.event_type_decisions()
returns table (event_type text, decision text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'event_type_decisions: admins only' using errcode = 'insufficient_privilege';
  end if;

  return query
  select k, 'approved'::text from public.room_sync_state st, unnest(st.approved_event_types) as k
  union all
  select k, 'rejected'::text from public.room_sync_state st, unnest(st.rejected_event_types) as k
  order by 1;
end
$$;

revoke execute on function public.event_type_review_queue() from public, anon;
revoke execute on function public.decide_event_type(text, text) from public, anon;
revoke execute on function public.undo_event_type_decision(text) from public, anon;
revoke execute on function public.event_type_decisions() from public, anon;
grant execute on function public.event_type_review_queue() to authenticated;
grant execute on function public.decide_event_type(text, text) to authenticated;
grant execute on function public.undo_event_type_decision(text) to authenticated;
grant execute on function public.event_type_decisions() to authenticated;
