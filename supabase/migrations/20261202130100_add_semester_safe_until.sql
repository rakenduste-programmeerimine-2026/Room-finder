-- The admin-set "safe until" date for the next-semester warning (#82, #20;
-- docs/data-model.md, 4.6).
--
-- One setting: the UTC instant of Tallinn midnight on the first day that gets
-- the warning. Null: not set, the fallback rule in src/lib/semester/ applies.
-- It lives in the existing one-row room_sync_state table instead of a new
-- table (the database & quality role's choice).
--
-- Reading: get_semester_safe_until(), for anon and authenticated too, since it
-- is not personal data; it returns this value only. Writing: the service role
-- (its default table access) until #72 adds is_admin() and #73 the admin panel.

alter table public.room_sync_state
  add column semester_safe_until timestamptz;

comment on column public.room_sync_state.semester_safe_until is
  'Admin-set start of the next-semester warning (#82): UTC instant of a Tallinn midnight, or null = not set.';

create function public.get_semester_safe_until()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select s.semester_safe_until from public.room_sync_state s where s.id
$$;

revoke execute on function public.get_semester_safe_until() from public;
grant execute on function public.get_semester_safe_until() to anon, authenticated, service_role;
