-- searches.started_at (#57; docs/data-model.md, section 4.3).
--
-- When the server claimed the search (pending -> running), so the "stuck"
-- rule (#23) can count from the real start. updated_at is no help there: an
-- owner's rename resets it. Set only by the trigger below, never by a client.

alter table public.searches add column started_at timestamptz;

-- Rows that already left pending get their creation time: a lower bound for
-- the start. Runs before the trigger exists, which would keep the old null.
update public.searches set started_at = created_at where status <> 'pending';

alter table public.searches
  add constraint searches_started_at_matches_status
    check ((status = 'pending') = (started_at is null));

comment on column public.searches.started_at is
  'When the server claimed the search (pending -> running). Set by a trigger only.';

-- Stamped when a search leaves pending, cleared if it ever returns to pending,
-- and otherwise kept: not even the service role can set it by hand.
create function public.searches_set_started_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    new.started_at := null;
  elsif old.status = 'pending' then
    new.started_at := now();
  else
    new.started_at := old.started_at;
  end if;
  return new;
end
$$;

create trigger searches_set_started_at
  before update on public.searches
  for each row execute function public.searches_set_started_at();

-- Inserts need no trigger: a client may only insert a pending search (insert
-- policy), and the check above rejects a pending search with a started_at.
