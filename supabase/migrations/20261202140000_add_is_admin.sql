-- Admins (#72; docs/data-model.md, 4.8).
--
-- An admin is a user signed in with email whose auth.users.raw_app_meta_data
-- holds "role": "admin". Supabase copies it into the JWT's app_metadata. Only
-- the service role (dashboard SQL or the Auth admin API) can set it: a user
-- can change only their own user_metadata. No admins table (the database &
-- quality role's choice). An anonymous user is never an admin.
--
-- The role is read from the JWT, so granting or revoking it takes effect when
-- the admin's token is next issued (sign-in or refresh, at most an hour).
-- Rule: every UPDATE and DELETE in a function has a WHERE (docs/data-model.md).

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin', false)
     and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
$$;

comment on function public.is_admin() is
  'True when the caller''s JWT has app_metadata.role = admin and is not anonymous (#72).';

-- Row level security policies may call it for any role.
revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- #82: an admin sets or clears the start of the next-semester warning (null:
-- the fallback rule applies). The service role keeps writing the table directly.
create function public.set_semester_safe_until(p_safe_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'set_semester_safe_until: admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.room_sync_state
  set semester_safe_until = p_safe_until
  where id;
end
$$;

revoke execute on function public.set_semester_safe_until(timestamptz) from public, anon;
grant execute on function public.set_semester_safe_until(timestamptz) to authenticated;
