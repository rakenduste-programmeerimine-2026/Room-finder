-- ASIO's room list in rooms (#53; nullable capacity #49; docs/data-model.md, 4.1).
--
-- The sync (#54) keeps asio_id, capacity, restricted and active in step with
-- ASIO. It never writes the fields the team curates by hand: aliases,
-- complexity, event_types and bookable_for_teaching. Rows without an asio_id
-- (seed DEMO- rooms, hand-added rooms) are not managed by the sync.

alter table public.rooms
  add column asio_id    text,
  add column restricted boolean not null default false,
  add column active     boolean not null default true,
  -- One ASIO room id per row. Nullable: a renamed room's old row gives the id
  -- up (#54 Decisions: "New room, old inactive"), and seed rows have none.
  add constraint rooms_asio_id_unique unique (asio_id),
  -- Length is a working limit (Unconfirmed): ASIO gives a numeric id today.
  add constraint rooms_asio_id_format
    check (asio_id is null or (char_length(asio_id) between 1 and 64 and asio_id = btrim(asio_id)));

-- Capacity may be unknown: 109 of 252 ASIO rooms have none (#53, #49).
alter table public.rooms
  alter column capacity drop not null,
  drop constraint rooms_capacity_positive,
  add constraint rooms_capacity_positive check (capacity is null or capacity > 0);

comment on column public.rooms.asio_id is
  'ASIO room id; null for rooms the sync does not manage (seed, hand-added) and for a renamed room''s old row.';
comment on column public.rooms.restricted is
  'ASIO''s "*": usage restrictions apply. Written by the sync.';
comment on column public.rooms.active is
  'False when ASIO no longer lists the room (#53: "Keep, mark inactive"). Clients still read it.';
comment on column public.rooms.capacity is
  'Seats, or null when unknown (#49). Written by the sync from ASIO.';
