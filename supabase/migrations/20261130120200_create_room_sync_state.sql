-- Room-list sync state (#53, #54; docs/data-model.md, 4.4).
--
-- One row: when the room list was last synced and when a sync was last
-- attempted. The 4th table: "refresh at most once a day for everyone" needs an
-- attempt time that two servers can claim atomically, also when the attempt
-- fails, and no column of the other tables can hold it.
--
-- Clients get nothing: no grants, RLS without policies. Server code reads and
-- claims through the functions below, with the secret key (#57). The service
-- role keeps its default table access, e.g. to reset the row in tests.

create table public.room_sync_state (
  id              boolean primary key default true,
  last_synced_at  timestamptz,
  last_attempt_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint room_sync_state_one_row check (id)
);

comment on table public.room_sync_state is
  'The single row of room-list sync state (#53). Server only.';

-- The row always exists, so a claim is one update and never races an insert.
insert into public.room_sync_state default values;

create trigger room_sync_state_set_updated_at
  before update on public.room_sync_state
  for each row execute function public.set_updated_at();

alter table public.room_sync_state enable row level security;
revoke all on table public.room_sync_state from anon, authenticated;

-- Stamps last_attempt_at = p_now only if the last attempt is at least
-- p_min_gap_ms old (or there was none). One update: Postgres re-checks the
-- condition under the row lock, so of two simultaneous claims one wins.
-- The caller gives the time, as the backend's contract does (#54).
create function public.claim_room_sync_attempt(p_now timestamptz, p_min_gap_ms bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_now is null or p_min_gap_ms is null or p_min_gap_ms < 0 then
    raise exception 'claim_room_sync_attempt: p_now and a gap >= 0 are required'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.room_sync_state
  set last_attempt_at = p_now
  where last_attempt_at is null
     or last_attempt_at <= p_now - p_min_gap_ms * interval '1 millisecond';
  return found;
end
$$;

-- One row, returned by PostgREST as one object.
create function public.get_room_sync_state(
  out last_synced_at timestamptz, out last_attempt_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.last_synced_at, s.last_attempt_at from public.room_sync_state s
$$;

-- Functions are executable by PUBLIC by default, and Supabase also grants new
-- functions to anon and authenticated. Only the server may call these.
revoke execute on function public.claim_room_sync_attempt(timestamptz, bigint)
  from public, anon, authenticated;
revoke execute on function public.get_room_sync_state()
  from public, anon, authenticated;
grant execute on function public.claim_room_sync_attempt(timestamptz, bigint) to service_role;
grant execute on function public.get_room_sync_state() to service_role;
